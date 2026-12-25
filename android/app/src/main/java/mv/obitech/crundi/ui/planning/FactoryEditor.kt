package mv.obitech.crundi.ui.planning

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.longOrNull
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FactoryJson
import mv.obitech.crundi.api.bool
import mv.obitech.crundi.api.model.CrField
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryDetail
import mv.obitech.crundi.api.model.FactoryEdge
import mv.obitech.crundi.api.model.FactoryIssue
import mv.obitech.crundi.api.model.FactoryMember
import mv.obitech.crundi.api.model.FactoryNode
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.FactorySettings
import mv.obitech.crundi.api.model.FactoryValidation
import mv.obitech.crundi.api.model.Option
import mv.obitech.crundi.api.model.Position
import mv.obitech.crundi.api.model.SkillBrief
import mv.obitech.crundi.api.model.ViewRow
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsBreadcrumb
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsCrumb
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsIssuesPill
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsPill
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.ds.DsScreenBar
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelectField
import mv.obitech.crundi.ui.ds.DsSheetNote
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.DsTree
import mv.obitech.crundi.ui.ds.DsTreeItem
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.ds.LocalDsReadOnly
import mv.obitech.crundi.ui.ds.dsEnabled
import mv.obitech.crundi.ui.ds.dsFade
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The factory editor (the build spec's 3.3; tools/factory-flow/src's Editor
 * and its panels). On a wider screen (641 dp and up) the web's desktop: the
 * bar, then the palette and the Team tree, the canvas, and the side panel.
 * On a phone the factory opens as its read view (O1): its tree, its team (a
 * person opens in a sheet), its issues, and Edit the flow, which opens the
 * canvas with Add, Edit, Team and Issues in a sheet over its lower half.
 * Touch first: tap a step to edit it, long-press and drag to move it,
 * long-press and let go to connect from it (then tap where it goes), tap a
 * connection's dot to change it. Changes save by themselves 1.2 seconds
 * after the last one, against the version they were made on (a change made
 * elsewhere meanwhile is a conflict, with Reload), and the server's
 * validation comes back with every save.
 */

enum class EditorTab(val label: String, val icon: String) { Add("Add", "plus"), Edit("Edit", "pencil"), Team("Team", "users"), Issues("Issues", "check"), DryRun("Dry run", "flask") }

/** As the web's save status: Saved, Saving…, Unsaved, Changed elsewhere, Not saved. */
enum class SaveState(val label: String) { Saved("Saved"), Saving("Saving…"), Dirty("Unsaved"), Conflict("Changed elsewhere"), Error("Not saved") }

/** Why nothing can be added or changed while a dry run is on. */
internal const val DRY_WHY = "End the dry run first"

/** What the side panel shows besides what is selected: the issues, this factory's runs, the Dry run. */
enum class SideView { Inspect, Issues, Runs, DryRun }

/** What the Edit panel is about: a step or a connection (neither: the factory's settings). */
sealed interface EditSel {
    data class Node(val id: String) : EditSel
    data class Edge(val id: String) : EditSel
}

/** The editor's own sizes (the build spec's 3.3: 208 | 1fr | 380, the palette's and the Team tree's rows). */
internal object EditorDimens {
    val Left = 208.dp
    val Side = 380.dp
    /** Under this canvas width the side panel lies over the canvas instead of beside it. */
    val SideBeside = 900.dp
    val PaletteRow = 32.dp
    val PaletteIcon = 14.dp
    val TeamRow = 28.dp
    val TeamText = 12.5.sp
    val TeamIcon = 12.dp
    val ErrorDot = 6.dp
    val PanelPadH = DsDimens.S4
    val PanelPadV = DsDimens.S3
    val FieldGap = DsDimens.S4
    val BranchRow = 32.dp
    /** The phone's sheet over the canvas: 56% of the screen. */
    const val PhoneSheet = 0.56f
}

/** The editor's state: the factory as edited, the server's last copy, and what the screen shows. */
@Stable
class FactoryEditorState(
    detail: FactoryDetail, val skills: List<SkillBrief> = emptyList(), val data: FactoryEditorData = FactoryEditorData.bundled,
    /** The machine's secrets by name (never values), when the server can pre-authorise them ([FactorySecrets]); null: the picker is hidden. */
    val secretList: List<mv.obitech.crundi.api.model.Secret>? = null,
    /** The owner's worker PCs, offered in the Runs on fields; null: none offered (not the owner, or an older server). */
    val workers: List<mv.obitech.crundi.api.model.Worker>? = null,
    /** The server has managers and branches ('factory-branches'). Without it the role switch, the branches list and the manager picker are hidden; what a factory already has of them is kept. */
    val branches: Boolean = true,
    /** What the server can do (CAPABILITIES): Auto-compact, a Finish that leads on, the Dry run. */
    val caps: Set<String> = emptySet(),
) {
    var factory by mutableStateOf(detail.factory)
        private set
    /** The server's last copy of the definition: saves go over it ([mv.obitech.crundi.api.FactoryJson]). */
    var raw: JsonObject? = detail.raw
    /** GET /api/factories/get's whole answer: the tree, the Auto-compact sizes, the models' windows. */
    val answer: JsonObject? = detail.answer
    /** The definition as the server sent it: its tree (in [answer]) is the server's while nothing has changed. */
    private val opened = detail.factory
    /** The read view's tree: the server's rows for the definition it sent, the same worked out here once it changes. */
    fun treeRows(): List<mv.obitech.crundi.api.model.ViewRow> = if (factory == opened) FactoryEdit.treeRows(factory, answer) else FactoryEdit.definitionTree(factory)
    var version by mutableIntStateOf(detail.factory.version)
    var validation by mutableStateOf(detail.validation)
    var save by mutableStateOf(SaveState.Saved)
    var saveError by mutableStateOf<String?>(null)
    /** When it last saved (ms), for the bar's "Saved 21:14". */
    var savedAt by mutableStateOf<Long?>(null)
    var selection by mutableStateOf<EditSel?>(null)
    var tab by mutableStateOf<EditorTab?>(null)
    /** The Dry run is open: its side panel, or the phone's tab. */
    val dryOpen get() = side == SideView.DryRun || tab == EditorTab.DryRun
    var rosterSel by mutableStateOf<String?>(null)
    var side by mutableStateOf(SideView.Inspect)
    /** On a phone: the canvas editor (Edit the flow) rather than the read view. */
    var phoneEdit by mutableStateOf(false)
    /** On a phone's read view: the person whose sheet is open, and the factory's settings sheet. */
    var personSheet by mutableStateOf<String?>(null)
    var settingsSheet by mutableStateOf(false)
    /** The phone's read view: the step a tree row opened, in a sheet over the read view (the web's onStep). */
    var stepSheet by mutableStateOf<String?>(null)
    /** The read view's open sections, as the web's: the flow and the team; the issues folded until asked for (the issues pill opens them). */
    var readOpen by mutableStateOf(setOf("tree", "team"))
    /** Team groups folded in the tree, by department ("" the Director's). */
    var teamFolded by mutableStateOf(setOf<String>())
    /** A step waiting for its person: whoever is added in the Team panel gets it. */
    var rosterAddTo by mutableStateOf<String?>(null)
    /** Connecting from a step's output: tap the step it goes to. */
    var connect by mutableStateOf<Pair<String, String>?>(null)
    var toast by mutableStateOf<String?>(null)
    var removing by mutableStateOf<String?>(null)
    var focusNode by mutableStateOf<String?>(null)
    var focusKey by mutableIntStateOf(0)
    /** Fit the canvas to the flow once more (the bar's Fit). */
    var fitKey by mutableIntStateOf(0)
    /** The middle of the screen, in factory coordinates: where Add puts a step. */
    var centre = Position()
    val history = EditHistory()
    /** The Dry run: kept while its panel is closed, its tokens shown on the canvas while it is open. */
    val dry = DryRunState()
    /** Why nothing can be added or changed now: a dry run walks this flow until it is ended; null when it can. */
    val dryWhy: String? get() = if (dry.step != null) DRY_WHY else null
    /** Said instead of adding or changing, while a dry run is on. */
    internal fun heldByDry(): Boolean { toast = dryWhy ?: return false; return true }
    /** Bumped on every change (and undo, redo): the autosave waits on it. */
    var rev by mutableIntStateOf(0)
        private set
    var savedRev by mutableIntStateOf(0)
    val dirty get() = rev != savedRev
    val skillNames: Set<String> = skills.map { it.name }.toSet()

    /** The server keeps Auto-compact per person. */
    val hasAutocompact get() = FactoryEdit.AUTOCOMPACT in caps
    /** A manager's Finish may lead on to a step of its parent's branch. */
    val onward get() = FactoryEdit.FINISH_ONWARD in caps
    /** The server can step the Dry run (POST /api/factories/dry-run). */
    val hasDryRun get() = FactoryDryRun.CAP in caps
    /** The Auto-compact sizes: the server's, else the editor's own (read once, from the answer the editor opened with). */
    val autocompactSizes: List<Long> = (answer?.get("autocompactSizes") as? kotlinx.serialization.json.JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.longOrNull }?.ifEmpty { null } ?: data.autocompact.sizes
    /** Each model's window, by alias or full id, as the server says. */
    val modelWindows: Map<String, Long> = (answer?.get("modelWindows") as? JsonObject)?.mapNotNull { (k, v) -> (v as? JsonPrimitive)?.longOrNull?.let { k to it } }?.toMap().orEmpty()

    /** A change, as the web's mutate: one undo step unless [key] repeats within 1.5 s (typing). None while a dry run is on. */
    fun mutate(key: String = "", fn: (Factory) -> Factory) {
        if (heldByDry()) return
        val prev = factory
        val next = fn(prev)
        if (next == prev) return
        history.record(prev, key)
        factory = next
        rev++
        if (save != SaveState.Conflict) save = SaveState.Dirty
    }

    // After a conflict "Changed elsewhere" and Reload stay, whatever is done here: nothing can be saved over the other version.
    fun undo() { if (!heldByDry()) history.undo(factory)?.let { factory = it; rev++; if (save != SaveState.Conflict) save = SaveState.Dirty } }
    fun redo() { if (!heldByDry()) history.redo(factory)?.let { factory = it; rev++; if (save != SaveState.Conflict) save = SaveState.Dirty } }

    val canUndo get() = rev >= 0 && dryWhy == null && history.canUndo
    val canRedo get() = rev >= 0 && dryWhy == null && history.canRedo

    /** What is not saved is let go of (Leave without saving, a deleted factory). */
    fun drop() { savedRev = rev }

    /** What cannot go on without the last changes (Start, Export, Duplicate), and why they are not saved; [did]: "Not started". */
    fun notWithout(did: String) = did + if (save == SaveState.Conflict) ": this factory was changed elsewhere. Reload shows the other version." else ": your last changes are not saved."

    /** The question before leaving with something unsaved (the web's and the PC client's words). */
    fun leaveQuestion(): DsAskSpec {
        val it = factory.name.let { n -> if (n.isEmpty()) "this factory" else "“$n”" }
        val why = saveError?.trim().orEmpty().ifEmpty { ErrorWords.OFFLINE }
        return DsAskSpec(
            "Leave without saving?",
            if (save == SaveState.Conflict) it.replaceFirstChar { c -> c.uppercaseChar() } + " was changed elsewhere, so your last changes are not saved. Stay to look at them; Reload then shows the other version."
            else "Your last changes to $it are not saved. $why" + if (why.last() in ".!?") "" else ".",
            confirm = "Leave without saving", danger = true, cancel = "Stay",
        )
    }

    /** The server's copy, as Reload after a conflict: history goes. */
    fun reloaded(d: FactoryDetail) {
        factory = d.factory; raw = d.raw; version = d.factory.version; validation = d.validation
        history.clear(); rev++; savedRev = rev; save = SaveState.Saved; saveError = null
    }

    /** Fields of the settings an older server does not have are hidden. */
    fun has(setting: String): Boolean = (raw?.get("settings") as? JsonObject)?.containsKey(setting) ?: true
    /** A usage limit an older server does not have (it drops it): hidden. */
    fun hasLimit(key: String): Boolean = (((raw?.get("settings") as? JsonObject)?.get("limits")) as? JsonObject)?.containsKey(key) ?: true
    /** Runs on (worker PCs, newer servers): the server sends it on every person. */
    val hasRunsOn: Boolean get() = (raw?.get("roster") as? kotlinx.serialization.json.JsonArray)?.firstOrNull()?.let { (it as? JsonObject)?.containsKey("runsOn") } ?: true
    /** Per-person presets (newer servers). */
    val hasMemberPresets: Boolean get() = (raw?.get("roster") as? kotlinx.serialization.json.JsonArray)?.firstOrNull()?.let { (it as? JsonObject)?.containsKey("presets") } ?: true

    /** Select, and open the sheet (on a phone); a step is brought into view. */
    fun select(s: EditSel?) {
        selection = s
        side = SideView.Inspect
        if (s != null) { tab = EditorTab.Edit; rosterSel = null; phoneEdit = true }
        val at = when (s) { is EditSel.Node -> s.id; is EditSel.Edge -> factory.edges.firstOrNull { it.id == s.id }?.source; null -> null }
        if (at != null) { focusNode = at; focusKey++ }
    }

    /** A person picked in the Team tree: their panel, and their node (if they have one) selected on the canvas. */
    fun selectPerson(id: String) {
        val node = factory.nodes.firstOrNull { FactoryEdit.rosterOfNode(it) == id && it.type != "start" }
        side = SideView.Inspect
        if (node != null) { selection = EditSel.Node(node.id); focusNode = node.id; focusKey++ } else selection = null
        rosterSel = id
        tab = EditorTab.Team
    }

    /** Tap on the empty canvas: as the web's phone, the sheet closes. */
    fun background() { if (connect != null) { connect = null; return }; selection = null; rosterSel = null; tab = null }

    fun tapNode(id: String) {
        val c = connect
        if (c == null) { select(EditSel.Node(id)); return }
        if (id == c.first || heldByDry()) { connect = null; return }
        // Led again to where it already leads: no edit, so its round limit and its note's rule and words stay.
        if (FactoryEdit.connected(factory, c.first, c.second, id)) { connect = null; return }
        val r = FactoryEdit.connect(factory, c.first, c.second, id, onward)
        if (r == null) { toast = "It cannot lead there"; return }
        mutate { r.first }
        connect = null
        if (r.second) toast = "That closes a loop, so it got a round limit of 3. Change it on the connection."
    }

    /** Long press: connect from this step, from its first output that leads nowhere yet. */
    fun startConnect(id: String, handle: String? = null) {
        if (heldByDry()) return
        val n = factory.nodes.firstOrNull { it.id == id } ?: return
        val outs = outputsFor(n)
        if (outs.isEmpty()) { toast = "End leads nowhere: only the Director's Finish reaches it"; return }
        val h = handle ?: outs.firstOrNull { o -> o != "note" && factory.edges.none { it.kind == "flow" && it.source == id && it.sourceHandle == o } } ?: outs.first()
        connect = id to h
        selection = EditSel.Node(id)
        phoneEdit = true
        focusNode = id; focusKey++
    }

    /** The outputs a step can be connected from here, notes included for people. */
    fun outputsFor(n: FactoryNode) = FactoryEdit.outputsOf(n) + if (n.type in FactoryEdit.AGENTS) listOf("note") else emptyList()

    fun add(kind: String) {
        if (heldByDry()) return
        val (f, id) = FactoryEdit.addNode(factory, kind, Position(centre.x - 110, centre.y - 40))
        mutate { f }
        selection = EditSel.Node(id)
        side = SideView.Inspect
        rosterSel = null
        if (kind == "employee:" && dsPhoneHint) { rosterAddTo = id; tab = EditorTab.Team } else tab = EditorTab.Edit
    }

    /** On a phone a new step's person is picked in the Team panel (wider, in the step's own panel). */
    var dsPhoneHint = true

    /** "Add a branch" to a manager or the Director. */
    fun addBranch(managerNodeId: String) { if (!heldByDry()) mutate { FactoryEdit.addBranch(it, managerNodeId) } }

    /** "Add a step after the Finish" (3.3.6), selected at once. */
    fun addAfterFinish(managerNodeId: String) {
        if (heldByDry()) return
        val r = FactoryEdit.addStepAfterFinish(factory, managerNodeId) ?: return
        mutate { r.first }
        select(EditSel.Node(r.second))
    }

    /** A person from a template (null: Blank), for the step that waits for one; their panel opens. */
    fun addPerson(p: PersonaTemplate?) {
        if (heldByDry()) return
        val m = FactoryEdit.newEmployee(factory, p, skillNames.takeIf { it.isNotEmpty() })
        val to = rosterAddTo
        mutate { FactoryEdit.addEmployee(it, m, to) }
        rosterSel = m.id
        rosterAddTo = null
        side = SideView.Inspect
        tab = EditorTab.Team
    }

    /** Remove someone from the team: asked first, unless they run a department that still holds branches or steps (then the reason is shown). */
    fun askRemove(id: String) {
        if (heldByDry()) return
        val why = FactoryEdit.cannotRemove(factory, id)
        if (why.isNotEmpty()) toast = why else removing = id
    }

    /** A manager whose node was deleted gets one again, where the view is. */
    fun placeManager(id: String) {
        if (heldByDry()) return
        // In the middle of the view, as any step added from this panel ([add]).
        mutate { FactoryEdit.makeManager(it, id, at = Position(centre.x - 110, centre.y - 40)) }
        factory.nodes.firstOrNull { FactoryEdit.isManagerNode(it) && it.employeeId == id }?.let { selection = EditSel.Node(it.id) }
        tab = EditorTab.Edit
    }

    fun deleteSelected() {
        if (heldByDry()) return
        when (val s = selection) {
            is EditSel.Node -> {
                // A manager's node that still runs a department stays: say why, as its switch does.
                val why = FactoryEdit.cannotDelete(factory, s.id)
                if (why.isNotEmpty()) { toast = why; return }
                mutate { FactoryEdit.deleteNodes(it, listOf(s.id)) }
            }
            is EditSel.Edge -> mutate { FactoryEdit.deleteEdge(it, s.id) }
            null -> {}
        }
        selection = null
    }

    /** Go to what an issue is about: the person, the step (centred), or the connection. */
    fun pick(it: FactoryIssue) {
        phoneEdit = true
        it.employeeId?.let { e -> rosterSel = e; tab = EditorTab.Team; side = SideView.Inspect; selection = null; return }
        val id = it.nodeId ?: it.nodeIds.firstOrNull()
        if (id != null) { select(EditSel.Node(id)); return }
        it.edgeId?.let { e -> select(EditSel.Edge(e)) }
    }

    /** "node:<id>", "edge:<id>", "emp:<id>": where to open (an issue tapped on the factory's page). */
    fun focusOn(where: String) {
        val (k, v) = where.substringBefore(':') to where.substringAfter(':', "")
        if (v.isEmpty()) return
        when (k) {
            "node" -> pick(FactoryIssue(nodeId = v))
            "edge" -> pick(FactoryIssue(edgeId = v))
            "emp" -> pick(FactoryIssue(employeeId = v))
        }
    }

    fun issuesFor(node: String? = null, edge: String? = null, employee: String? = null): List<Pair<FactoryIssue, Boolean>> =
        (validation.errors.map { it to true } + validation.warnings.map { it to false }).filter { (i, _) ->
            (node != null && (i.nodeId == node || node in i.nodeIds)) || (edge != null && i.edgeId == edge) || (employee != null && i.employeeId == employee)
        }

    /** A person has an error of their own, or on one of their steps: the Team tree's red dot. */
    fun personHasError(id: String): Boolean = validation.errors.any { e ->
        e.employeeId == id || factory.nodes.any { n -> FactoryEdit.rosterOfNode(n) == id && (e.nodeId == n.id || n.id in e.nodeIds) }
    }
}

/** What the editor does outside itself: start a run, open one, duplicate, export, delete, step the Dry run. */
class EditorActions(
    val runs: List<FactoryRun> = emptyList(),
    val onStart: () -> Unit = {},
    val onOpenRun: (String) -> Unit = {},
    val onDuplicate: () -> Unit = {},
    val onExport: () -> Unit = {},
    val onDelete: () -> Unit = {},
    val onSaveNow: () -> Unit = {},
    /** One step of the Dry run: { definition, state, log, action } to the server's answer. */
    val dryRun: (suspend (JsonObject, kotlinx.serialization.json.JsonElement?, List<String>, JsonObject) -> JsonObject)? = null,
)

// ═══ Route ═══

@Composable
fun FactoryEditRoute(id: String, focus: String = "") {
    val services = LocalAppServices.current
    val api = services.api
    val nav = LocalNavigator.current
    val scope = rememberCoroutineScope()
    val ctx = androidx.compose.ui.platform.LocalContext.current
    var load by remember { mutableStateOf<Load<FactoryEditorState>>(Load.Loading) }
    var runs by remember { mutableStateOf<List<FactoryRun>>(emptyList()) }
    val lock = remember { Mutex() }
    /** Where to go once what is not saved has been; null: nowhere. */
    var wanted by remember { mutableStateOf<(() -> Unit)?>(null) }
    /** Where to go once "Leave without saving?" is answered; null: not asked. */
    var asking by remember { mutableStateOf<(() -> Unit)?>(null) }
    var deleting by remember { mutableStateOf(false) }
    LaunchedEffect(id) {
        load = try {
            val caps = services.shell.state.value.capabilities
            val d = api.factories.get(id)
            val skills = runCatching { api.factories.skills() }.getOrDefault(emptyList())
            val secretList = if (FactorySecrets.supported(caps)) runCatching { api.secrets.list().secrets }.getOrNull() else null
            val workers = if (mv.obitech.crundi.api.WorkersApi.supported(caps)) runCatching { api.workers.list().workers }.getOrNull() else null
            val branches = FactoryEdit.branchesSupported(caps)
            Load.Ready(FactoryEditorState(d, skills, secretList = secretList, workers = workers, branches = branches, caps = caps).apply { if (focus.isNotEmpty()) focusOn(focus) })
        } catch (e: ApiException) { Load.Failed(errorText(e)) }
        runs = runCatching { api.factories.runs().filter { it.factoryId == id } }.getOrDefault(emptyList())
    }
    val st = load.valueOrNull

    /** Save what is not saved yet, one save at a time. False: it did not (a conflict, an error). */
    suspend fun saveNow(st: FactoryEditorState): Boolean = lock.withLock {
        if (!st.dirty || st.save == SaveState.Conflict) return@withLock !st.dirty
        val sent = st.rev
        st.save = SaveState.Saving
        try {
            val d = api.factories.save(st.factory, st.raw, st.version)
            st.version = d.factory.version; st.raw = d.raw ?: st.raw; st.validation = d.validation
            st.savedRev = sent
            st.save = if (st.dirty) SaveState.Dirty else SaveState.Saved
            st.saveError = null
            st.savedAt = System.currentTimeMillis()
            true
        } catch (e: ApiException) {
            if (e.body?.bool("conflict") == true) st.save = SaveState.Conflict else { st.save = SaveState.Error; st.saveError = errorText(e) }
            false
        }
    }

    if (st != null) LaunchedEffect(st, st.rev) {
        if (!st.dirty) return@LaunchedEffect
        delay(1200)
        // Not in this effect: the next change must not cancel a save in flight.
        scope.launch { saveNow(st) }
    }
    if (st != null) LaunchedEffect(st.toast) { if (st.toast != null) { delay(4000); st.toast = null } }

    /** Everything typed until now is with the server, what was typed while it went too. */
    suspend fun settle(st: FactoryEditorState): Boolean { while (st.dirty) if (!saveNow(st)) return false; return true }

    // Away by another way (a tab of the app, the screen turned): what is not saved yet goes now, as on the web.
    if (st != null) DisposableEffect(st) {
        onDispose { if (st.dirty && st.save != SaveState.Conflict) PlanningScope.launch(kotlinx.coroutines.Dispatchers.Main.immediate) { saveNow(st) } }
    }

    /** Out of the editor to [to], once everything is saved; when it cannot be, asked first, with why. The last place asked for is where it goes. */
    fun leave(to: () -> Unit) {
        val s = st
        if (s == null || !s.dirty) { to(); return }
        if (asking != null) { asking = to; return }
        val first = wanted == null
        wanted = to
        if (first) scope.launch {
            val ok = settle(s)
            val go = wanted ?: to
            wanted = null
            if (ok) go() else asking = go
        }
    }
    // Whatever opens something else in the editor's place, wherever it was pressed, asks the same.
    val leaveNow by rememberUpdatedState<(() -> Unit) -> Unit> { go -> leave(go) }
    DisposableEffect(nav) {
        val gate: (() -> Unit) -> Unit = { go -> leaveNow(go) }
        nav.gate = gate
        onDispose { if (nav.gate === gate) nav.gate = null }
    }
    fun back() = leave { nav.back() }
    BackHandler {
        when {
            st?.connect != null -> st.connect = null
            st?.tab != null -> st.tab = null
            st != null && st.phoneEdit && dsPhoneNow(ctx) -> { st.phoneEdit = false; st.selection = null }
            else -> back()
        }
    }
    /** What the server starts, copies or gives out is what it has: [act] goes on once it has this, else says why not ("Not started: …"). */
    fun onceSaved(did: String, could: String, act: suspend () -> Unit) {
        scope.launch {
            if (st != null && !settle(st)) { st.toast = st.notWithout(did); return@launch }
            try { act() } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { st?.toast = "$could: " + errorText(e) }
        }
    }
    val actions = EditorActions(
        runs = runs,
        onStart = { onceSaved("Not started", "Could not start it") { nav.to(FactoryRoutes.start(id)) } },
        onOpenRun = { r -> leave { nav.to(FactoryRoutes.run(r)) } },
        onDuplicate = { onceSaved("Not copied", "Could not copy it") { val copy = api.factories.duplicate(id); nav.to(FactoryRoutes.edit(copy.factory.id)) } },
        onExport = { onceSaved("Not exported", "Could not export it") { val f = api.factories.export(id); FactoryFiles.share(ctx, FactoryFiles.fileName(st?.factory?.name.orEmpty()), FactoryFiles.text(f)) } },
        onDelete = { deleting = true },
        onSaveNow = { st?.let { s -> s.save = if (s.save == SaveState.Error) SaveState.Dirty else s.save; scope.launch { saveNow(s) } } },
        dryRun = { def, state, log, action -> api.factories.dryRun(def, state, log, action) },
    )
    FactoryEditorScreen(
        load, onBack = { back() },
        onReload = { s ->
            scope.launch { try { s.reloaded(api.factories.get(id)) } catch (e: ApiException) { s.toast = "Could not reload it: " + errorText(e).ifEmpty { "the server gave no reason" } } }
        },
        onRetry = { s -> s.save = SaveState.Dirty; scope.launch { saveNow(s) } },
        actions = actions,
    )
    asking?.let { to -> st?.let { s -> DsAsk(s.leaveQuestion(), onOk = { asking = null; s.drop(); to() }, onCancel = { asking = null }) } }
    if (deleting) DsDialog({ deleting = false }, "Delete “${st?.factory?.name.orEmpty().ifEmpty { "Untitled factory" }}”?", description = "Runs that already started keep their own copy") {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
            DsButton("Cancel", { deleting = false }, variant = DsButtonVariant.Ghost)
            DsButton("Delete", { deleting = false; scope.launch { runCatching { api.factories.delete(id) }.onSuccess { st?.drop(); nav.back() }.onFailure { e -> st?.toast = "Could not delete it: " + errorText(e) } } }, variant = DsButtonVariant.Danger)
        }
    }
}

private fun dsPhoneNow(ctx: android.content.Context) = ctx.resources.configuration.screenWidthDp <= DsDimens.PhoneMaxWidth.value

// ═══ Screen ═══

@Composable
fun FactoryEditorScreen(
    load: Load<FactoryEditorState>,
    onBack: () -> Unit = {},
    onReload: (FactoryEditorState) -> Unit = {},
    onRetry: (FactoryEditorState) -> Unit = {},
    actions: EditorActions = EditorActions(),
) {
    val st = load.valueOrNull
    BoxWithConstraints(Modifier.fillMaxSize().background(DsColors.Bg0).imePadding()) {
        val phone = maxWidth <= DsDimens.PhoneMaxWidth
        when {
            load is Load.Loading -> Column(Modifier.fillMaxSize()) {
                PlainBar("Factory", onBack)
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { DsSpinner() }
            }
            load is Load.Failed -> Column(Modifier.fillMaxSize()) {
                PlainBar("Factory", onBack)
                DsAlertLine(DsAlertTone.Bad, load.message, Modifier.padding(DsDimens.S4))
            }
            st == null -> {}
            phone -> {
                st.dsPhoneHint = true
                if (st.phoneEdit) PhoneEditor(st, onBack = { st.phoneEdit = false; st.selection = null; st.tab = null; st.connect = null }, onReload, onRetry, actions)
                else {
                    ReadView(st, onBack, onReload, onRetry, actions)
                    EditorToast(st, Modifier.align(Alignment.BottomCenter))
                }
            }
            else -> {
                st.dsPhoneHint = false
                WideEditor(st, onBack, onReload, onRetry, actions)
            }
        }
        st?.removing?.let { id ->
            val f = st.factory
            val r = f.roster.firstOrNull { it.id == id }
            val steps = FactoryEdit.stepsOf(f, id)
            // The web's words (Editor.jsx): the question as its title, and the steps that go with them.
            DsDialog(
                { st.removing = null }, "Remove ${r?.name?.ifEmpty { null } ?: "this person"} from the team?",
                description = if (steps > 0) "Their $steps ${if (steps == 1) "step goes" else "steps go"} from the flow too" else null,
            ) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
                    DsButton("Cancel", { st.removing = null }, variant = DsButtonVariant.Ghost)
                    DsButton("Remove", { st.removing = null; st.mutate { FactoryEdit.removeEmployee(it, id) }; st.rosterSel = null }, variant = DsButtonVariant.Danger)
                }
            }
        }
    }
}

/** A bar with the breadcrumb only, while the factory loads or failed to. */
@Composable
private fun PlainBar(title: String, onBack: () -> Unit) {
    DsScreenBar(crumbs = { DsBreadcrumb(listOf(DsCrumb("Factories", onClick = onBack), DsCrumb(title)), icon = "factory") })
}

/** "Saved 21:14" (the time mono), "Saving…", "Unsaved", "Changed elsewhere", "Not saved", and "· draft" while it cannot run. */
internal fun saveWords(st: FactoryEditorState): AnnotatedString {
    val at = st.savedAt
    val draft = if (st.validation.ok) "" else " · draft"
    return if (st.save == SaveState.Saved && at != null) dsFigures("Saved ", java.text.SimpleDateFormat("HH:mm", java.util.Locale.ROOT).format(java.util.Date(at)), draft, figure = DsColors.T3)
    else AnnotatedString(st.save.label + draft)
}

// ═══ The wider screen: bar, palette and team, canvas, side panel ═══

@Composable
private fun WideEditor(st: FactoryEditorState, onBack: () -> Unit, onReload: (FactoryEditorState) -> Unit, onRetry: (FactoryEditorState) -> Unit, actions: EditorActions) {
    val folds = rememberFrameFolds(st.factory.id)
    Column(Modifier.fillMaxSize()) {
        EditorBar(st, onBack, actions, folds)
        SaveBanners(st, onReload, onRetry)
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val beside = maxWidth - EditorDimens.Left >= EditorDimens.SideBeside
            val panelOpen = st.selection != null || st.rosterSel != null || st.side != SideView.Inspect
            Row(Modifier.fillMaxSize()) {
                LeftColumn(st, Modifier.width(EditorDimens.Left).fillMaxHeight())
                VLine()
                Box(Modifier.weight(1f).fillMaxHeight()) {
                    EditorCanvas(st, folds, Modifier.fillMaxSize(), overview = true)
                    if (!beside && panelOpen) Row(Modifier.align(Alignment.CenterEnd).fillMaxHeight()) {
                        VLine()
                        SidePanel(st, actions, Modifier.width(EditorDimens.Side).fillMaxHeight())
                    }
                }
                if (beside) {
                    VLine()
                    SidePanel(st, actions, Modifier.width(EditorDimens.Side).fillMaxHeight())
                }
            }
        }
    }
}

@Composable
private fun VLine() = Box(Modifier.width(DsDimens.Hairline).fillMaxHeight().background(DsColors.Line))

@Composable
private fun HLine(modifier: Modifier = Modifier) = Box(modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))

/**
 * The editor's bar (3.3.1): the breadcrumb, Editor | Runs, the save state, Open all and Close all, the issues
 * pill, Undo and Redo, "…" (Tidy, Fit, Dry run, settings, Export, Duplicate, Delete), Save, Start a factory.
 */
@Composable
private fun EditorBar(st: FactoryEditorState, onBack: () -> Unit, actions: EditorActions, folds: FrameFolds) = BoxWithConstraints {
    val w = maxWidth
    var more by remember { mutableStateOf(false) }
    val v = st.validation
    val hasFrames = FactoryEdit.departments(st.factory).isNotEmpty()
    DsScreenBar(
        crumbs = {
            DsBreadcrumb(listOf(DsCrumb("Factories", onClick = onBack), DsCrumb(st.factory.name.ifEmpty { "Untitled factory" })), icon = "factory", modifier = Modifier.weight(1f, fill = false))
            Spacer(Modifier.width(DsDimens.S3))
            DsSegmented(
                listOf("Editor", "Runs"), if (st.side == SideView.Runs) 1 else 0,
                { i -> st.side = if (i == 1) SideView.Runs else SideView.Inspect },
                counts = listOf(null, actions.runs.size.toString()),
            )
        },
        // Short of room "Saved" goes; a save that failed or met another's never does.
        meta = { if (w >= DsPlanningDimens.BarFoldMost || st.save == SaveState.Error || st.save == SaveState.Conflict) Text(saveWords(st), style = DsType.Meta.copy(color = DsColors.T3), maxLines = 1, softWrap = false) },
        actions = {
            if (hasFrames) {
                DsButton("Open all", { folds.openAll() }, variant = DsButtonVariant.Ghost, small = true, icon = "max", iconOnly = w < DsPlanningDimens.BarFold)
                DsButton("Close all", { folds.closeAll(FactoryEdit.departments(st.factory).keys) }, variant = DsButtonVariant.Ghost, small = true, icon = "min", iconOnly = w < DsPlanningDimens.BarFold)
            }
            DsIssuesPill(v.errors.size, v.warnings.size, { st.side = SideView.Issues; st.tab = EditorTab.Issues }, words = w >= DsPlanningDimens.BarFoldMore)
            DsIconButton("undo", "Undo", { st.undo() }, enabled = st.canUndo)
            DsIconButton("redo", "Redo", { st.redo() }, enabled = st.canRedo)
            Box {
                DsIconButton("more", "More", { more = true }, open = more)
                DsMenu(more, { more = false }, alignEnd = true) {
                    DsMenuItem("Tidy the layout", { more = false; tidy(st) }, icon = "layers", description = st.dryWhy, unavailable = st.dryWhy != null)
                    DsMenuItem("Fit to the window", { more = false; st.fitKey++ }, icon = "fit")
                    DsMenuItem("Dry run", { more = false; st.side = SideView.DryRun }, icon = "flask")
                    DsMenuItem("Factory settings", { more = false; st.selection = null; st.rosterSel = null; st.side = SideView.Inspect }, icon = "sliders")
                    DsMenuSeparator()
                    DsMenuItem("Export", { more = false; actions.onExport() }, icon = "download")
                    DsMenuItem("Duplicate", { more = false; actions.onDuplicate() }, icon = "copy")
                    DsMenuItem("Delete", { more = false; actions.onDelete() }, icon = "trash", danger = true)
                }
            }
            DsButton("Save", actions.onSaveNow, small = true, enabled = st.dirty || st.save == SaveState.Error)
            DsButton(
                "Start a factory", actions.onStart, variant = DsButtonVariant.Primary, small = true, icon = "play", enabled = v.ok, iconOnly = w < DsPlanningDimens.BarFoldMost,
                hint = if (v.ok) null else "Fix the ${v.errors.size} error${if (v.errors.size == 1) "" else "s"} first",
            )
        },
    )
}

/** Tidy: the server's layout, the same on every client whatever is closed (layoutFactory). */
private fun tidy(st: FactoryEditorState) {
    if (st.heldByDry()) return
    st.mutate { FactoryEdit.layout(it) }
    st.fitKey++
}

@Composable
private fun SaveBanners(st: FactoryEditorState, onReload: (FactoryEditorState) -> Unit, onRetry: (FactoryEditorState) -> Unit) {
    when (st.save) {
        SaveState.Conflict -> DsAlertLine(DsAlertTone.Warn, "This factory was changed somewhere else. Reload it to see the latest version; your changes here are not saved.", Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "Reload", onAction = { onReload(st) })
        SaveState.Error -> DsAlertLine(DsAlertTone.Bad, st.saveError ?: "Not saved", Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), actionLabel = "Retry", onAction = { onRetry(st) })
        else -> {}
    }
}

/** The canvas, editing: the flow with its frames, connecting, moving, and the toast. */
@Composable
private fun EditorCanvas(st: FactoryEditorState, folds: FrameFolds, modifier: Modifier, overview: Boolean = false) {
    Box(modifier) {
        val f = st.factory
        val sel = st.selection
        val c = st.connect
        FactoryGraph(
            f, if (st.dryOpen) st.dry.step?.run else null, (sel as? EditSel.Node)?.id, { id -> if (id != null) st.tapNode(id) },
            edit = GraphEdit(
                selectedEdge = (sel as? EditSel.Edge)?.id,
                connectFrom = c,
                canConnectTo = { t -> c != null && FactoryEdit.canConnect(f, c.first, c.second, t, st.onward) },
                onMove = { id, p -> st.mutate { FactoryEdit.moveNode(it, id, FactoryEdit.snap(p)) } },
                onLongPress = { st.startConnect(it) },
                still = st.dryWhy != null,
                onEdge = { st.select(EditSel.Edge(it)) },
                onBackground = { st.background() },
                onViewCentre = { st.centre = it },
                focusNode = st.focusNode, focusKey = st.focusKey,
                // Each step's first error beside it on the canvas, and the connections with one in --bad.
                issues = nodeErrors(st.validation),
                edgeIssues = st.validation.errors.mapNotNull { it.edgeId?.ifEmpty { null } }.toSet(),
                fitKey = st.fitKey,
                validation = st.validation,
            ),
            folds = folds,
            overview = overview,
            holders = st.dryOpen && st.dry.step != null,
            minimap = overview,
        )
        if (c != null) ConnectBar(st, c, Modifier.align(Alignment.TopCenter))
        EditorToast(st, Modifier.align(Alignment.BottomCenter))
    }
}

/** What an act here came to, over the foot of the canvas or of the phone's read view. */
@Composable
private fun EditorToast(st: FactoryEditorState, modifier: Modifier) {
    st.toast?.let { t ->
        Text(
            t, style = DsType.Desc.copy(color = DsColors.T1),
            modifier = modifier.padding(DsDimens.S3).background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
        )
    }
}

// ═══ Left column: Add to the flow, and the Team (3.3.2) ═══

@Composable
private fun LeftColumn(st: FactoryEditorState, modifier: Modifier) {
    Column(modifier.background(DsColors.Bg1).verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S2, vertical = DsDimens.S3)) {
        DryAddNote(st)
        Palette(st)
        Spacer(Modifier.height(DsDimens.S4))
        DsSectionHead("Team", count = st.factory.roster.size.toString())
        TeamTree(st, small = true)
        AddPerson(st, Modifier.padding(top = DsDimens.S1))
    }
}

/** Over what adds to the flow or the team, while a dry run is on (the web's ff-left__why). */
@Composable
private fun DryAddNote(st: FactoryEditorState) {
    if (st.dryWhy != null) Hint("Nothing can be added during a dry run. End it first.", Modifier.padding(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S1, bottom = DsDimens.S2))
}

/**
 * The fields of a person, a step, a connection or the factory. While a dry run is on they open and read as ever, the
 * note over them, and take no change (the walk goes over this flow); the words in them stay.
 */
@Composable
private fun DryHeld(st: FactoryEditorState, content: @Composable () -> Unit) {
    if (st.dryWhy != null) Hint("Nothing can be changed during a dry run. End it first.")
    CompositionLocalProvider(LocalDsReadOnly provides (st.dryWhy != null), content = content)
}

/** What only opens or goes somewhere among them: live during a dry run too. */
@Composable
private fun DryLive(content: @Composable () -> Unit) = CompositionLocalProvider(LocalDsReadOnly provides false, content = content)

/** A tap on what is not a control of the design system's own (a chip, the Finish's row), off and faded with the fields it is among. */
@Composable
private fun Modifier.fieldTap(onClick: () -> Unit): Modifier = alpha(dsFade(true)).clickable(enabled = dsEnabled(true), onClick = onClick)

/** The flow's items as one-line rows (3.3.2): tap to add it in the middle of the view. */
@Composable
private fun Palette(st: FactoryEditorState) {
    val f = st.factory
    val node = (st.selection as? EditSel.Node)?.let { s -> f.nodes.firstOrNull { it.id == s.id } }
    val leads = node != null && node.type == "manager" && st.branches
    val person = node != null && node.type in FactoryEdit.AGENTS
    val why = st.dryWhy
    var decision by remember { mutableStateOf(false) }
    DsSectionHead("Add to the flow")
    PaletteRow("user", "Step", why = why) { st.add("employee:") }
    Box {
        PaletteRow("decide", "Decision", open = decision, why = why) { decision = true }
        DsMenu(decision, { decision = false }, beside = true) {
            DsMenuItem("Yes or no", { decision = false; st.add("decision:yesno") })
            DsMenuItem("Pick one", { decision = false; st.add("decision:one") })
            DsMenuItem("Pick any", { decision = false; st.add("decision:many") }, description = "Comes with its Join")
        }
    }
    PaletteRow("branch", "Branch", right = if (leads) null else "Manager only", enabled = leads, why = why) { node?.let { n -> st.addBranch(n.id) } }
    PaletteRow("join", "Join", why = why) { st.add("join") }
    PaletteRow("wait", "Wait", why = why) { st.add("wait") }
    PaletteRow("ask", "Ask me", why = why) { st.add("ask") }
    PaletteRow("note", "Note", right = if (person) null else "From a person", enabled = person, why = why) { node?.let { st.startConnect(it.id, "note") } }
    // A manager whose node was deleted is offered again, as its manager node (the web's palette).
    if (st.branches) for (r in FactoryEdit.managersWithoutNode(f)) PaletteRow("crown", r.name.ifEmpty { "Unnamed" }, right = "Place", why = why) { st.placeManager(r.id) }
}

/** One palette row: 32 high, a 14 icon, 8 to the words, a quiet word at the end; greyed when it cannot be used now ([why], for a screen reader: [DryAddNote] says it on screen). */
@Composable
private fun PaletteRow(icon: String, label: String, right: String? = null, enabled: Boolean = true, open: Boolean = false, why: String? = null, onClick: () -> Unit) {
    val able = enabled && why == null
    Row(
        Modifier.fillMaxWidth().heightIn(min = EditorDimens.PaletteRow)
            .background(if (open) DsColors.Bg3 else Color.Transparent, DsDimens.ShapeCtl)
            .clickable(enabled = able, onClick = onClick)
            .then(if (why != null) Modifier.semantics { stateDescription = why } else Modifier)
            .padding(horizontal = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon(icon, size = EditorDimens.PaletteIcon, tint = if (able) DsColors.T2 else DsColors.T3)
        Text(label, style = DsType.Control.copy(color = if (able) DsColors.T1 else DsColors.T3), modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (right != null) Text(right, style = DsType.Meta.copy(color = DsColors.T3), maxLines = 1, softWrap = false)
    }
}

/**
 * The Team by department (3.3.2): a group row per department (a chevron, its name, a count) and its people
 * (a crown in --warn for the Director, in the accent for a manager; a red dot when they have an error), the
 * selected one on --bg3. 28 high on a wider screen, 44 on a phone.
 */
@Composable
private fun TeamTree(st: FactoryEditorState, small: Boolean, onPerson: (String) -> Unit = { st.selectPerson(it) }) {
    val f = st.factory
    val rowH = if (small) EditorDimens.TeamRow else DsDimens.Touch
    for (g in FactoryEdit.teamGroups(f)) {
        if (g.people.isEmpty()) continue
        val folded = g.id in st.teamFolded
        Row(
            Modifier.fillMaxWidth().heightIn(min = rowH).clickable { st.teamFolded = if (folded) st.teamFolded - g.id else st.teamFolded + g.id }.padding(horizontal = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) {
            DsIcon(if (folded) "chevron-right" else "chevron-down", size = EditorDimens.TeamIcon, tint = DsColors.T3)
            Text(g.name, style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(g.people.size.toString(), style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T3))
        }
        if (!folded) for (p in g.people) {
            val director = p.id == FactoryEdit.MANAGER_ID
            val manager = p.role == "manager"
            val selected = st.rosterSel == p.id || ((st.selection as? EditSel.Node)?.id?.let { id -> f.nodes.firstOrNull { it.id == id } }?.let { FactoryEdit.rosterOfNode(it) } == p.id && st.rosterSel == null)
            Row(
                Modifier.fillMaxWidth().heightIn(min = rowH).background(if (selected) DsColors.Bg3 else Color.Transparent, DsDimens.ShapeCtl)
                    .clickable { onPerson(p.id) }.padding(start = DsDimens.S5, end = DsDimens.S2),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                DsIcon(if (director || manager) "crown" else "user", size = EditorDimens.TeamIcon, tint = when { director -> DsColors.Warn; manager -> DsColors.Accent; else -> DsColors.T3 })
                Text(FactoryEdit.shownName(p).ifEmpty { "Unnamed" }, style = DsType.Desc.copy(color = DsColors.T1, fontSize = EditorDimens.TeamText), modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (st.personHasError(p.id)) Box(Modifier.size(EditorDimens.ErrorDot).background(DsColors.Bad, CircleShape))
            }
        }
    }
}

/** "Add a person" (ghost small, plus): the persona templates, then Blank. */
@Composable
private fun AddPerson(st: FactoryEditorState, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        DsButton(if (st.rosterAddTo != null) "Add someone for this step" else "Add a person", { open = true }, variant = DsButtonVariant.Ghost, small = true, icon = "plus", enabled = st.dryWhy == null, hint = st.dryWhy)
        Choices(open, { open = false }, "Add a person", "Templates are starting points: change the persona however you like") {
            for (p in st.data.personas) ChoiceRow(p.name, { open = false; st.addPerson(p) }, icon = "user")
            ChoiceRow("Blank", { open = false; st.addPerson(null) }, icon = "plus")
        }
    }
}

// ═══ Side panel (3.3.4) ═══

@Composable
private fun SidePanel(st: FactoryEditorState, actions: EditorActions, modifier: Modifier) {
    Column(modifier.background(DsColors.Bg1)) {
        when (st.side) {
            SideView.Issues -> { PanelHead("alert-circle", "Issues", null, onClose = { st.side = SideView.Inspect }); PanelBody { IssuesPanel(st.validation) { st.pick(it) } } }
            SideView.Runs -> { PanelHead("history", "Runs", actions.runs.size.toString(), onClose = { st.side = SideView.Inspect }); PanelBody { RunsPanel(actions) } }
            SideView.DryRun -> { PanelHead("flask", "Dry run", null, role = dryRunRole(st.dry), roleTint = DsColors.T3, onClose = { st.side = SideView.Inspect }); PanelBody { DryRunPanel(st, actions) } }
            SideView.Inspect -> InspectPanel(st)
        }
    }
}

/** What is selected, in the side panel: a person, a step, a connection, else the factory's settings. */
@Composable
private fun ColumnScope.InspectPanel(st: FactoryEditorState) {
    val f = st.factory
    val node = (st.selection as? EditSel.Node)?.let { s -> f.nodes.firstOrNull { it.id == s.id } }
    val edge = (st.selection as? EditSel.Edge)?.let { s -> f.edges.firstOrNull { it.id == s.id } }
    val person = st.rosterSel?.let { id -> f.roster.firstOrNull { it.id == id } }
        ?: node?.takeIf { it.type in FactoryEdit.AGENTS }?.let { n -> f.roster.firstOrNull { it.id == FactoryEdit.rosterOfNode(n) } }
    val close = { st.selection = null; st.rosterSel = null; st.tab = null }
    when {
        person != null -> {
            val n = node?.takeIf { FactoryEdit.rosterOfNode(it) == person.id } ?: if (person.role == "manager" || person.id == FactoryEdit.MANAGER_ID) f.nodes.firstOrNull { it.type == "manager" && FactoryEdit.rosterOfNode(it) == person.id } else null
            SelHead(st, person, n, null, close)
            PanelBody { DryHeld(st) { PersonFields(st, person, n) } }
        }
        node != null -> { SelHead(st, null, node, null, close); PanelBody { DryHeld(st) { NodeFields(st, node) } } }
        edge != null -> { SelHead(st, null, null, edge, close); PanelBody { DryHeld(st) { EdgeFields(st, edge) } } }
        else -> { SelHead(st, null, null, null, null); PanelBody { DryHeld(st) { SettingsFields(st) } } }
    }
}

/**
 * The head of what is selected, as the web's PanelHead: its icon and name, its role word in its tone (the
 * Director --warn, a manager the accent, the rest --t3), then Copy as JSON, Delete (a person: Remove from the
 * team) and Close. The side panel, the phone's Edit sheet and the read view's sheets all use it.
 */
@Composable
private fun SelHead(st: FactoryEditorState, person: FactoryMember?, node: FactoryNode?, edge: FactoryEdge?, onClose: (() -> Unit)?, onBack: (() -> Unit)? = null, bare: Boolean = false) {
    val f = st.factory
    val clip = LocalClipboardManager.current
    val able = st.dryWhy == null
    fun copy(e: kotlinx.serialization.json.JsonElement) = clip.setText(AnnotatedString(e.toString()))
    when {
        person != null -> {
            val dir = person.id == FactoryEdit.MANAGER_ID
            val tone = if (dir) DsColors.Warn else if (person.role == "manager") DsColors.Accent else DsColors.T3
            PanelHead(
                if (dir || person.role == "manager") "crown" else "user", FactoryEdit.shownName(person).ifEmpty { "Unnamed" }, null, role = roleWord(f, person), iconTint = tone, roleTint = tone,
                onCopy = { copy(if (node != null) JsonObject(mapOf("person" to CrundiJson.encodeToJsonElement(person), "node" to CrundiJson.encodeToJsonElement(node))) else CrundiJson.encodeToJsonElement(person)) },
                onDelete = if (dir) null else ({ st.askRemove(person.id) }), canDelete = able, deleteLabel = "Remove from the team", onClose = onClose, onBack = onBack, bare = bare,
            )
        }
        node != null -> {
            val tone = if (node.type == "manager") (if (FactoryEdit.isManagerNode(node)) DsColors.Accent else DsColors.Warn) else DsColors.T3
            PanelHead(
                lookOf(node).icon, FactoryEdit.nodeName(f, node), null, role = FactoryEdit.kindWord(node), iconTint = tone, roleTint = tone,
                onCopy = { copy(CrundiJson.encodeToJsonElement(node)) },
                onDelete = if (FactoryEdit.isFixed(node)) null else ({ st.selection = EditSel.Node(node.id); st.deleteSelected() }), canDelete = able, onClose = onClose, onBack = onBack, bare = bare,
            )
        }
        edge != null -> {
            val note = edge.kind == "note"
            val finish = edge.sourceHandle == "finish"
            PanelHead(
                if (note) "note" else if (finish) "flag" else "arrow-down", if (note) "Note" else if (finish) "Finish" else "Connection", null,
                role = if (note) "a message, not control" else null, roleTint = DsColors.T3, onCopy = { copy(CrundiJson.encodeToJsonElement(edge)) },
                onDelete = if (finish) null else ({ st.selection = EditSel.Edge(edge.id); st.deleteSelected() }), canDelete = able, onClose = onClose, onBack = onBack, bare = bare,
            )
        }
        else -> PanelHead("factory", f.name.ifEmpty { "Untitled factory" }, null, role = "Factory settings", roleTint = DsColors.T3, onCopy = { copy(CrundiJson.encodeToJsonElement(f)) }, onClose = onClose, onBack = onBack, bare = bare)
    }
}

/** The Dry run's head: "no Claude, nothing spent" until it starts, then its handoffs (DryRun.jsx). */
internal fun dryRunRole(d: DryRunState): String {
    val run = d.step?.run ?: return if (d.step == null) "no Claude, nothing spent" else "Handoffs 0"
    return "Handoffs ${run.handoffs}" + if (run.status == "waiting") ", waiting for you" else ""
}

/** The person's role word, as the web's panel says it: "Director", "Manager of Web shell", "Employee", "Employee, not in the flow". */
private fun roleWord(f: Factory, p: FactoryMember): String = when {
    p.id == FactoryEdit.MANAGER_ID -> "Director"
    p.role == "manager" -> "Manager of " + p.department.orEmpty().ifEmpty { FactoryEdit.shownName(p).ifEmpty { "Department" } }
    FactoryEdit.homeOfPerson(f, p.id).inFlow -> "Employee"
    else -> "Employee, not in the flow"
}

/** The panel's head (ds-ph without frame): back, the icon, the name at 13/500, the role word in its tone, then Copy as JSON, Delete and Close. */
@Composable
private fun PanelHead(
    icon: String, title: String, count: String?, role: String? = null, iconTint: Color = DsColors.T3, roleTint: Color = DsColors.Accent,
    onCopy: (() -> Unit)? = null, onDelete: (() -> Unit)? = null, canDelete: Boolean = true, deleteLabel: String = "Delete", onClose: (() -> Unit)? = null, onBack: (() -> Unit)? = null,
    /** In a sheet's padded body: no hairline under it and no padding of its own. */
    bare: Boolean = false,
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = DsPlanningDimens.BarH).drawBehind {
            if (bare) return@drawBehind
            val h = DsDimens.Hairline.toPx()
            drawLine(DsColors.Line, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h)
        }.padding(start = if (bare) 0.dp else if (onBack != null) DsDimens.S1 else DsDimens.S4, end = if (bare) 0.dp else DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        if (onBack != null) DsIconButton("chevron-left", "Back", onBack)
        DsIcon(icon, size = DsDimens.IconBtn, tint = iconTint)
        // The name keeps its words; the role word gives way first.
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(title, style = DsType.Label.copy(color = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (count != null) Text(count, style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T3))
            Text(role.orEmpty(), style = DsType.Meta.copy(color = roleTint), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        }
        if (onCopy != null) DsIconButton("copy", "Copy as JSON", onCopy)
        if (onDelete != null) DsIconButton("trash", deleteLabel, onDelete, enabled = canDelete)
        if (onClose != null) DsIconButton("x", "Close", onClose)
    }
}

@Composable
private fun ColumnScope.PanelBody(content: @Composable ColumnScope.() -> Unit) {
    Column(
        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = EditorDimens.PanelPadH, vertical = EditorDimens.PanelPadV),
        verticalArrangement = Arrangement.spacedBy(EditorDimens.FieldGap),
    ) {
        content()
        Spacer(Modifier.height(DsDimens.S6))
    }
}

/** This factory's runs (the bar's Runs): a row each, newest first; a tap opens it. */
@Composable
private fun ColumnScope.RunsPanel(actions: EditorActions) {
    if (actions.runs.isEmpty()) Hint("No runs of this factory yet. Start a factory to run it on a project.")
    for (r in actions.runs.sortedByDescending { it.createdAt?.toString().orEmpty() }) {
        val (word, tone) = runStatus(r.status, r.waitingOn)
        DsListRow(
            r.cr?.title.orEmpty().ifEmpty { r.factoryName.ifEmpty { "Run" } }, id = FactoryWords.short(r).ifEmpty { null }, sub = r.project + " · " + word,
            lead = { DsStatusDot(when (tone) { DsColors.Ok -> DsDotKind.Ok; DsColors.Warn -> DsDotKind.Warn; DsColors.Bad -> DsDotKind.Bad; else -> DsDotKind.Idle }) },
            onClick = { actions.onOpenRun(r.id) },
        )
    }
}

// ═══ A person (Roster.jsx; the side panel's fields, 3.3.4) ═══

@Composable
private fun PersonFields(st: FactoryEditorState, r: FactoryMember, node: FactoryNode?) {
    val f = st.factory
    val isDirector = r.id == FactoryEdit.MANAGER_ID
    val isManager = r.role == "manager"
    fun set(key: String = "", fn: (FactoryMember) -> FactoryMember) = st.mutate(key) { FactoryEdit.updateMember(it, r.id, fn) }
    Alerts(st.issuesFor(employee = r.id) + (node?.let { st.issuesFor(node = it.id) }.orEmpty()))
    // Shown as they read everywhere (an old "Manager" says Director); what is typed is what is saved.
    Field("Name") { Line("rn:" + r.id, FactoryEdit.shownName(r), { v -> set("rn:" + r.id) { it.copy(name = v.take(80)) } }) }
    var more by remember(r.id) { mutableStateOf(false) }
    if (!isDirector && st.branches) {
        val why = if (isManager) FactoryEdit.cannotUnmanage(f, r.id) else ""
        val dept = r.department.orEmpty().ifEmpty { FactoryEdit.shownName(r).ifEmpty { "Department" } }
        Field("Role", if (isManager) "Has its own department and branches" + (if (why.isNotEmpty()) ". Switching back is refused while $dept holds any: $why." else "") else "A manager runs a department: branches that start at its node and come back to it") {
            DsSegmented(listOf("Employee", "Manager"), if (isManager) 1 else 0, { i ->
                if (i == 1 && !isManager) st.mutate { FactoryEdit.makeManager(it, r.id, node?.id) }
                else if (i == 0 && isManager) { if (why.isEmpty()) st.mutate { FactoryEdit.unmakeManager(it, r.id) } else st.toast = "To switch the manager role off: $why" }
            }, icons = listOf("user", "crown"), fill = true, modifier = Modifier.fillMaxWidth())
        }
    } else if (!isDirector && isManager) DsAlertLine(DsAlertTone.Warn, "This server does not support managers and branches", icon = "alert-triangle")
    // Every person but the Director: their department (a manager names theirs) and whom they report to.
    if (!isDirector) {
        val home = FactoryEdit.homeOfPerson(f, r.id)
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            Field("Department", modifier = Modifier.weight(1f)) {
                if (isManager) Line("dept:" + r.id, r.department.orEmpty(), { v -> set("dept:" + r.id) { it.copy(department = v.take(80)) } }, placeholder = FactoryEdit.shownName(r).ifEmpty { "Department" })
                else DsSmallField(home.name, {}, Modifier.fillMaxWidth(), readOnly = true, height = DsPlanningDimens.Field32)
            }
            Field("Reports to", modifier = Modifier.weight(1f)) { DryLive { ReportsTo(st, home.parent) } }
        }
    }
    Field("Persona", "Who they are and how they work. They read it and act as it says. /skill-name names a skill they should use.") {
        DsTextArea(if (isDirector) FactoryEdit.shownPersona(r.persona) else r.persona, { v -> set("rp:" + r.id) { it.copy(persona = v) } }, Modifier.fillMaxWidth(), panel = true, minLines = 4, maxLines = 14)
        MentionChips(r.persona, st)
    }
    Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3), verticalAlignment = Alignment.Top) {
        Field("Model", modifier = Modifier.weight(1f)) { ModelField(st, r) }
        if (!isDirector) Field("Memory", modifier = Modifier.weight(1f)) {
            DsSegmented(listOf("Keep", "Fresh"), if (r.memory == "fresh") 1 else 0, { i -> set { it.copy(memory = if (i == 1) "fresh" else "keep") } }, fill = true, modifier = Modifier.fillMaxWidth())
        }
    }
    if (!isDirector) Hint(when {
        isManager -> "Keep is recommended for managers: it holds the context of the department"
        r.memory == "fresh" -> "A new session each time: useful for reviewers, who should look with fresh eyes"
        else -> "One session for the whole run: they remember earlier steps"
    })
    AutocompactField(st, r)
    if (!isDirector) ToolsField(st, r) { more = true }
    if (node != null && node.type == "manager" && st.branches) BranchesField(st, node)
    else if (node != null && node.type == "manager" && !isManager && FactoryEdit.branchesOf(node).isNotEmpty()) DsAlertLine(DsAlertTone.Warn, "This server does not support managers and branches", icon = "alert-triangle")
    if (node != null && FactoryEdit.isManagerNode(node) && st.branches) FinishField(st, node)
    // The step itself, when one of theirs is selected.
    if (node != null && node.type == "employee") StepOfPerson(st, node)
    MoreFields(st, r, node, more) { more = !more }
    if (node != null) Connections(st, node)
}

/** Reports to (Panel.jsx): the manager or the Director over this person, with its crown; a tap opens that person. */
@Composable
private fun ReportsTo(st: FactoryEditorState, parentId: String) {
    val f = st.factory
    val parent = f.nodes.firstOrNull { it.id == parentId }
    val name = parent?.let { if (FactoryEdit.isManagerNode(it)) FactoryEdit.nodeName(f, it) else "Director" }
    DsSelectField(name ?: "Nobody yet", {
        val p = parent ?: return@DsSelectField
        st.selection = EditSel.Node(p.id); st.rosterSel = FactoryEdit.rosterOfNode(p); st.personSheet = st.personSheet?.let { FactoryEdit.rosterOfNode(p) }; st.stepSheet = st.stepSheet?.let { p.id }
    }, enabled = parent != null, label = "Reports to", icon = if (parent != null) "crown" else null)
}

/** Model and effort in one field ("Opus 5.5, high"): the model's rows, then the effort's. */
@Composable
private fun ModelField(st: FactoryEditorState, r: FactoryMember) {
    var open by remember { mutableStateOf(false) }
    fun set(fn: (FactoryMember) -> FactoryMember) = st.mutate { FactoryEdit.updateMember(it, r.id, fn) }
    Box {
        DsSelectField(FactoryEdit.modelLabel(r.model, r.effort), { open = true }, open = open, label = "Model and effort")
        Choices(open, { open = false }, "Model") {
            for ((k, v) in FactoryEdit.modelOptions(r.model)) ChoiceRow(if (k.isEmpty()) "Default" else v, { set { it.copy(model = k) } }, ticked = k == r.model, description = if (k.isEmpty()) "The machine's default model" else null)
            Separator()
            for ((k, v) in FactoryEdit.EFFORTS) ChoiceRow(if (k.isEmpty()) "Default effort" else v.replaceFirstChar { it.uppercase() } + " effort", { set { it.copy(effort = k) } }, ticked = k == r.effort)
        }
    }
}

/**
 * Auto-compact (3.3.5): "Auto" or a size (mono), opening its menu (a sheet on the phone): Auto, then the sizes up
 * to the person's model's window, the current one ticked. Without the server's 'factory-autocompact' it says so.
 */
@Composable
private fun AutocompactField(st: FactoryEditorState, r: FactoryMember) {
    var open by remember { mutableStateOf(false) }
    val cur = FactoryEdit.autocompactOf(r, st.data.autocompact)
    val window = FactoryEdit.windowOf(r.model, st.modelWindows, st.data.autocompact)
    Field("Auto-compact", if (st.hasAutocompact) FactoryEdit.autocompactHint(r) else "This server does not support it") {
        Box {
            DsSelectField(FactoryEdit.autocompactWord(cur), { open = true }, open = open, enabled = st.hasAutocompact, label = "Auto-compact")
            Choices(open, { open = false }, "Auto-compact", "For this person's chats in this factory", note = "Applies from this person's next start in a run") {
                ChoiceRow("Auto", { open = false; st.mutate { FactoryEdit.setAutocompact(it, r.id, null) } }, ticked = cur == null, description = "Claude Code's own setting")
                for (n in FactoryEdit.autocompactChoices(cur, window, st.autocompactSizes)) ChoiceRow(FactoryEdit.autocompactWord(n), { open = false; st.mutate { FactoryEdit.setAutocompact(it, r.id, n) } }, ticked = cur == n, mono = true, value = FactoryEdit.tokensLong(n))
            }
        }
    }
}

/**
 * Tools (3.3.4) as chips, as the web's: Files (can edit files) and Commands (can run commands), each a tap to give
 * or take away; Secrets (on when the factory gives any, chosen in its settings); the permission presets this person
 * has (the factory's own are everyone's and fixed, theirs have an x); then Add (dashed), whose menu gives back Files
 * or Commands, adds a preset, or opens More tool rules.
 */
@Composable
private fun ToolsField(st: FactoryEditorState, r: FactoryMember, onRules: () -> Unit) {
    val s = st.factory.settings
    var add by remember { mutableStateOf(false) }
    fun set(fn: (FactoryMember) -> FactoryMember) = st.mutate { FactoryEdit.updateMember(it, r.id, fn) }
    val bypass = st.has("teamMode") && s.teamMode == "bypass"
    val canEdit = FactoryEdit.canEditFiles(r)
    val canRun = "Bash" !in r.tools.deny
    val on = (r.presets + s.presets).toSet()
    val presets = if (st.hasMemberPresets && !bypass) st.data.presets else emptyList()
    Field("Tools") {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            ToolChip("Files", "file", canEdit) { set { FactoryEdit.setCanEditFiles(it, !canEdit) } }
            ToolChip("Commands", "terminal", canRun) { set { FactoryEdit.setCanRun(it, !canRun) } }
            DsPill("Secrets", off = s.secrets.isEmpty(), icon = "key")
            for (p in presets.filter { it.key in on }) {
                val everyone = p.key in s.presets
                if (everyone) DsPill(p.label, icon = "shield")
                else DsPill(p.label, icon = "shield", onRemove = { set { it.copy(presets = it.presets - p.key) } })
            }
            Box {
                Box(Modifier.fieldTap { add = true }) { DsPill("Add", dashed = true, icon = "plus") }
                Choices(add, { add = false }, "Add a tool", "What this person may also do without asking") {
                    if (!canEdit) ChoiceRow("Files", { add = false; set { FactoryEdit.setCanEditFiles(it, true) } }, icon = "file", description = "Can edit files")
                    if (!canRun) ChoiceRow("Commands", { add = false; set { FactoryEdit.setCanRun(it, true) } }, icon = "terminal", description = "Can run commands (each one still asks, unless a rule allows it)")
                    for (p in presets.filter { it.key !in on }) ChoiceRow(p.label, { add = false; set { it.copy(presets = (it.presets + p.key).distinct()) } }, icon = "shield")
                    Separator()
                    ChoiceRow("More tool rules", { add = false; onRules() }, icon = "settings", description = "Claude Code rules this person is always or never allowed")
                }
            }
        }
    }
}

@Composable
private fun ToolChip(label: String, icon: String, on: Boolean, onClick: () -> Unit) {
    Box(Modifier.fieldTap(onClick).semantics { stateDescription = if (on) "On" else "Off" }) { DsPill(label, off = !on, icon = icon) }
}

/**
 * Branches (3.3.4): a mono count, one row each (32 between hairlines: the branch icon, its name, "2 people, loop
 * max 3", or its first error in --bad); a tap selects the branch's first connection, where it is renamed or
 * removed. Then Add a branch.
 */
@Composable
private fun BranchesField(st: FactoryEditorState, node: FactoryNode) {
    val rows = FactoryEdit.branchRows(st.factory, node.id, st.validation.errors)
    Column {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text("Branches", style = DsType.Meta.copy(color = DsColors.T2))
            Text(rows.size.toString(), style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T3))
        }
        Spacer(Modifier.height(DsDimens.S2))
        if (rows.isEmpty()) Hint("None yet: the step has its one way out, as before. With branches, each goes out on its own and they work at the same time.")
        else HLine()
        for (b in rows) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = EditorDimens.BranchRow).clickable(enabled = b.first != null) { b.first?.let { st.select(EditSel.Edge(it)) } },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                DsIcon("branch", size = DsDimens.IconRow, tint = DsColors.T3)
                Text(b.name, style = DsType.Desc.copy(color = DsColors.T1, fontWeight = FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Spacer(Modifier.weight(1f))
                if (b.error.isNotEmpty()) Text(b.error, style = DsType.Meta.copy(color = DsColors.Bad), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(2f, fill = false))
                else Text(FactoryEdit.branchWords(b), style = DsType.Meta.copy(color = DsColors.T3), maxLines = 1, softWrap = false)
            }
            HLine()
        }
        Spacer(Modifier.height(DsDimens.S2))
        DsButton("Add a branch", { st.addBranch(node.id) }, variant = DsButtonVariant.Ghost, small = true, icon = "plus", enabled = st.dryWhy == null, hint = st.dryWhy)
        if (rows.isNotEmpty()) Hint("Each starts at this node and comes back to it. They work at the same time, each its own loop; the Finish is refused while one is out.")
    }
}

/**
 * Finish goes to (3.3.6): where this manager's Finish leads, and its menu: its parent's node, each step of its
 * parent's branch a Finish may reach, and Add a step after the Finish. Only with 'factory-finish-onward'.
 */
@Composable
private fun FinishField(st: FactoryEditorState, node: FactoryNode) {
    if (!st.onward) return
    val f = st.factory
    var open by remember { mutableStateOf(false) }
    val fin = f.edges.firstOrNull { it.source == node.id && it.sourceHandle == "finish" && it.kind != "note" }
    Field("Finish goes to", "The branch carries on after the Finish and still ends at the Director") {
        Box {
            Row(
                Modifier.fillMaxWidth().alpha(dsFade(true)).heightIn(min = DsPlanningDimens.Field32).background(if (open) DsColors.Bg3 else DsColors.Bg2, DsDimens.ShapeField)
                    .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeField).clickable(enabled = dsEnabled(true)) { open = true }.padding(horizontal = DsDimens.S3, vertical = DsDimens.S1),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                DsIcon("flask", size = DsDimens.IconRow, tint = DsColors.Ok)
                Text(FactoryEdit.finishWords(f, node.id), style = DsType.Control.copy(color = DsColors.T1), modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
                DsIcon("chevron-down", size = DsPlanningDimens.FieldChev, tint = DsColors.T3)
            }
            Choices(open, { open = false }, "Finish goes to", "Its parent, or on to a step of its parent's branch") {
                for (id in FactoryEdit.finishTargets(f, node.id, onward = true)) {
                    val t = f.nodes.firstOrNull { it.id == id } ?: continue
                    ChoiceRow(FactoryEdit.nodeName(f, t), {
                        open = false
                        if (!FactoryEdit.connected(st.factory, node.id, "finish", id)) FactoryEdit.connect(st.factory, node.id, "finish", id, onward = true)?.let { r -> st.mutate { r.first } }
                    }, icon = lookOf(t).icon, ticked = fin?.target == id)
                }
                ChoiceRow("Add a step after the Finish", { open = false; st.addAfterFinish(node.id) }, icon = "plus", ticked = false, why = st.dryWhy)
            }
        }
    }
}

/** The step a person's panel was opened from: its label, who does it, where it runs. */
@Composable
private fun StepOfPerson(st: FactoryEditorState, node: FactoryNode) {
    val f = st.factory
    fun set(key: String = "", fn: (FactoryNode) -> FactoryNode) = st.mutate(key) { FactoryEdit.updateNode(it, node.id, fn) }
    DsSectionHead("This step")
    Field("Label", "Shown on the canvas; also how the team refers to this step") {
        Line("label:" + node.id, FactoryEdit.shownLabel(node), { v -> set("label:" + node.id) { it.copy(label = v.take(120)) } }, placeholder = FactoryEdit.kindWord(node))
    }
    WhoDoesIt(st, node)
    if (st.hasRunsOn) {
        val who = f.roster.firstOrNull { it.id == node.employeeId }?.runsOn.orEmpty()
        RunsOnField("ro:" + node.id, node.runsOn.orEmpty(), st.workers, "As the person: " + who.ifEmpty { "this server" },
            "Leave empty to run where the person runs (their Team setting). A worker PC's name runs this step there.") { v -> set("ro:" + node.id) { it.copy(runsOn = v.take(80)) } }
    }
}

/** Who does an employee step: a person of the team (a manager only on their own node), or someone new. */
@Composable
private fun WhoDoesIt(st: FactoryEditorState, node: FactoryNode) {
    val f = st.factory
    var open by remember { mutableStateOf(false) }
    val employees = f.roster.filter { it.id != FactoryEdit.MANAGER_ID && (it.role != "manager" || it.id == node.employeeId) }
    Field("Who does this step") {
        Box {
            DsSelectField(f.roster.firstOrNull { it.id == node.employeeId }?.let { FactoryEdit.shownName(it) }.orEmpty(), { open = true }, placeholder = "Nobody yet", open = open, label = "Who does this step")
            Choices(open, { open = false }, "Who does this step") {
                for (p in employees) ChoiceRow(p.name.ifEmpty { "Unnamed" }, { open = false; st.mutate { FactoryEdit.updateNode(it, node.id) { n -> n.copy(employeeId = p.id) } } }, icon = "user", ticked = p.id == node.employeeId)
                ChoiceRow("Add someone to the team", { open = false; st.rosterAddTo = node.id; st.rosterSel = null; st.tab = EditorTab.Team }, icon = "plus", ticked = false, why = st.dryWhy)
            }
        }
    }
}

/** Runs on, Pinned skills, the tool rules and how many steps are theirs, under a folding More (3.3.4). */
@Composable
private fun MoreFields(st: FactoryEditorState, r: FactoryMember, node: FactoryNode?, open: Boolean, onToggle: () -> Unit) {
    val f = st.factory
    val isDirector = r.id == FactoryEdit.MANAGER_ID
    fun set(key: String = "", fn: (FactoryMember) -> FactoryMember) = st.mutate(key) { FactoryEdit.updateMember(it, r.id, fn) }
    Column {
        DsSectionHead("More", folded = !open, onToggle = onToggle)
        if (open) Column(verticalArrangement = Arrangement.spacedBy(EditorDimens.FieldGap)) {
            if (st.hasRunsOn) RunsOnField("ro:" + r.id, r.runsOn.orEmpty(), st.workers, "This server",
                if (isDirector) "Empty: this server. On a PC, the run pauses while that PC is offline." else "Empty: this server. On a PC, their steps wait while it is offline; a step can name its own.") { v -> set("ro:" + r.id) { it.copy(runsOn = v.take(80)) } }
            if (node != null && node.type == "manager" && st.hasRunsOn) {
                RunsOnField("ron:" + node.id, node.runsOn.orEmpty(), st.workers, "As the person: " + r.runsOn.orEmpty().ifEmpty { "this server" },
                    "Leave empty to run where the person runs (above). A worker PC's name runs this step there.", label = "This step runs on") { v -> st.mutate("ron:" + node.id) { FactoryEdit.updateNode(it, node.id) { n -> n.copy(runsOn = v.take(80)) } } }
            }
            Field("Pinned skills", "Comma separated. Same as naming them in the persona.") {
                TextListField("rs:" + r.id, r.skills, "frontend-design, run", stripSlash = true) { v -> set("rs:" + r.id) { it.copy(skills = v) } }
                val offer = st.skills.map { it.name }.distinct().filter { it !in r.skills }
                if (offer.isNotEmpty()) {
                    Hint("On this machine (tap to pin):")
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                        for (n in offer.take(40)) Box(Modifier.fieldTap { set { it.copy(skills = it.skills + n) } }) { DsPill("/$n", edge = true, mono = true) }
                    }
                }
            }
            if (!isDirector) {
                Field("Always allowed (this person only)", "Claude Code rules, comma separated, e.g. Bash(npm test:*)") {
                    TextListField("ta:" + r.id, r.tools.allow, "", mono = true) { v -> set("ta:" + r.id) { it.copy(tools = it.tools.copy(allow = v)) } }
                }
                Field("Never allowed") { TextListField("td:" + r.id, r.tools.deny, "", mono = true) { v -> set("td:" + r.id) { it.copy(tools = it.tools.copy(deny = v)) } } }
            }
            Hint(if (isDirector) "The Director runs the whole factory" else FactoryEdit.stepsOf(f, r.id).let { n -> "In $n step${if (n == 1) "" else "s"} of the flow" })
        }
    }
}

// ═══ A step (Inspector.jsx NodeInspector) ═══

@Composable
private fun NodeFields(st: FactoryEditorState, node: FactoryNode) {
    val f = st.factory
    val kind = FactoryEdit.kindWord(node)
    fun set(key: String = "", fn: (FactoryNode) -> FactoryNode) = st.mutate(key) { FactoryEdit.updateNode(it, node.id, fn) }
    Alerts(st.issuesFor(node = node.id))
    Field("Label", "Shown on the canvas; also how the team refers to this step") {
        // Shown as it reads everywhere (an old "Manager" label says Director); what is typed is what is saved.
        Line("label:" + node.id, FactoryEdit.shownLabel(node), { v -> set("label:" + node.id) { it.copy(label = v.take(120)) } }, placeholder = kind)
    }
    when (node.type) {
        "employee" -> {
            WhoDoesIt(st, node)
            if (st.hasRunsOn) RunsOnField("ro:" + node.id, node.runsOn.orEmpty(), st.workers, "As the person: this server",
                "Leave empty to run where the person runs (their Team setting). A worker PC's name runs this step there.") { v -> set("ro:" + node.id) { it.copy(runsOn = v.take(80)) } }
        }
        "manager" -> if (FactoryEdit.isManagerNode(node)) {
            if (!st.branches) DsAlertLine(DsAlertTone.Warn, "This server does not support managers and branches", icon = "alert-triangle")
            if (st.branches) {
                var open by remember { mutableStateOf(false) }
                Field("Who manages here", "One person per manager node. Someone who already manages elsewhere is not offered.") {
                    Box {
                        DsSelectField(f.roster.firstOrNull { it.id == node.employeeId }?.name.orEmpty(), { open = true }, placeholder = "Nobody yet", open = open)
                        Choices(open, { open = false }, "Who manages here") {
                            for (m in FactoryEdit.managerCandidates(f, node.id)) ChoiceRow(FactoryEdit.managerChoiceLabel(m), { open = false; st.mutate { FactoryEdit.setManagerOf(it, node.id, m.id) } }, icon = "crown", ticked = m.id == node.employeeId)
                        }
                    }
                }
                BranchesField(st, node)
            }
        } else {
            if (st.branches) BranchesField(st, node)
            else if (FactoryEdit.branchesOf(node).isNotEmpty()) DsAlertLine(DsAlertTone.Warn, "This server does not support managers and branches", icon = "alert-triangle")
        }
        "decision" -> {
            val d = node.decision ?: mv.obitech.crundi.api.model.FactoryDecision()
            Field("Question", "Answered at handoff. You can name skills with /skill-name.") {
                DsTextArea(d.question, { v -> set("q:" + node.id) { it.copy(decision = d.copy(question = v)) } }, Modifier.fillMaxWidth(), placeholder = "Does it need a UI change?", panel = true, minLines = 2)
                MentionChips(d.question, st)
            }
            Field("Kind of answer", when (d.kind) { "many" -> "Runs the picked ones in parallel; its Join waits for them"; else -> null }) {
                DsSegmented(listOf("Yes or no", "Pick one", "Pick any"), when (d.kind) { "one" -> 1; "many" -> 2; else -> 0 }, { i -> st.mutate { FactoryEdit.setDecisionKind(it, node.id, listOf("yesno", "one", "many")[i]) } }, fill = true, modifier = Modifier.fillMaxWidth())
            }
            if (d.kind != "yesno") Field("Options") {
                ChoiceList(d.options, 2, "Add option", { items -> set("opts:" + node.id) { it.copy(decision = d.copy(options = items)) } },
                    onRemove = { o -> st.mutate { FactoryEdit.removeOption(it, node.id, o) } }, onAdd = { st.mutate { FactoryEdit.addOption(it, node.id) } })
            }
            if (d.kind == "yesno") {
                DsCheckbox(d.review, { v -> set { it.copy(decision = d.copy(review = v)) } }, label = "This is a review gate (approval)")
                if (d.review) Hint("\"No\" needs at least one open blocking finding saying what must change; \"yes\" needs none left open. Findings carry over between rounds, so reviewers check last round's requests first, and nits become follow-ups instead of blocking.")
            }
            var open by remember { mutableStateOf(false) }
            Field("Who answers", "Usually whoever arrives here. After a Join or an Ask me, someone has to be named.") {
                Box {
                    DsSelectField(d.answeredBy?.let { a -> f.roster.firstOrNull { it.id == a }?.let { FactoryEdit.shownName(it).ifEmpty { it.id } } } ?: "Whoever arrives", { open = true }, open = open)
                    Choices(open, { open = false }, "Who answers") {
                        ChoiceRow("Whoever arrives", { open = false; set { it.copy(decision = d.copy(answeredBy = null)) } }, ticked = d.answeredBy == null)
                        for (p in f.roster) ChoiceRow(FactoryEdit.shownName(p).ifEmpty { p.id }, { open = false; set { it.copy(decision = d.copy(answeredBy = p.id)) } }, icon = if (p.id == FactoryEdit.MANAGER_ID || p.role == "manager") "crown" else "user", ticked = d.answeredBy == p.id)
                    }
                }
            }
        }
        "ask" -> {
            val a = node.ask ?: mv.obitech.crundi.api.model.FactoryAsk()
            Field("What you are asked", "You get a notification and the run waits for your reply") {
                DsTextArea(a.prompt, { v -> set("ask:" + node.id) { it.copy(ask = a.copy(prompt = v)) } }, Modifier.fillMaxWidth(), placeholder = "Ship it?", panel = true, minLines = 2)
                MentionChips(a.prompt, st)
            }
            Field("Replies") {
                ChoiceList(a.replies, 1, "Add reply", { items -> set("rep:" + node.id) { it.copy(ask = a.copy(replies = items)) } },
                    onRemove = { o -> st.mutate { FactoryEdit.removeReply(it, node.id, o) } }, onAdd = { st.mutate { FactoryEdit.addReply(it, node.id) } })
            }
        }
        "wait" -> WaitFields(st, node)
        "join" -> {
            val forks = f.nodes.filter { it.type == "decision" && it.decision?.kind == "many" }
            var open by remember { mutableStateOf(false) }
            Field("Joins the branches of", "The pick-any decision whose parallel branches meet here") {
                if (forks.isEmpty()) Hint("There is no pick-any decision yet")
                else Box {
                    DsSelectField(forks.firstOrNull { it.id == node.join?.forkId }?.let { it.label.ifEmpty { null } ?: it.decision?.question?.ifEmpty { null } ?: "Decision" }.orEmpty(), { open = true }, placeholder = "Pick the decision", open = open)
                    Choices(open, { open = false }, "Joins the branches of") {
                        for (d in forks) ChoiceRow(d.label.ifEmpty { null } ?: d.decision?.question?.ifEmpty { null } ?: "Decision", { open = false; set { it.copy(join = mv.obitech.crundi.api.model.FactoryJoin(d.id)) } }, icon = "decide", ticked = d.id == node.join?.forkId)
                    }
                }
            }
        }
        "start" -> Hint("The task you give when starting the factory enters here and goes to the Director")
        "end" -> Hint("Only the Director's Finish reaches here. The Director then presents the result and you decide whether to merge it.")
    }
    Connections(st, node)
}

@Composable
private fun WaitFields(st: FactoryEditorState, node: FactoryNode) {
    val w = node.wait ?: mv.obitech.crundi.api.model.FactoryWait()
    fun set(key: String = "", fn: (mv.obitech.crundi.api.model.FactoryWait) -> mv.obitech.crundi.api.model.FactoryWait) = st.mutate(key) { FactoryEdit.updateNode(it, node.id) { n -> n.copy(wait = fn(n.wait ?: w)) } }
    val kinds = listOf(
        "command" to "A command to succeed (CI, a deploy, a health check)",
        "signal" to "A signal (a URL called by CI or a hook, or you)",
        "time" to "A length of time",
        "until" to "A time of day",
    )
    var open by remember { mutableStateOf(false) }
    Field("Wait for") {
        Box {
            DsSelectField(kinds.firstOrNull { it.first == w.kind }?.second.orEmpty(), { open = true }, open = open)
            Choices(open, { open = false }, "Wait for") {
                for ((k, v) in kinds) ChoiceRow(v, { open = false; st.mutate { FactoryEdit.setWaitKind(it, node.id, k) } }, ticked = k == w.kind)
            }
        }
    }
    when (w.kind) {
        "time" -> Field("Minutes") { NumField("wm:" + node.id, w.minutes.toInt(), 1, 10080, none = 1) { v -> set("wm:" + node.id) { it.copy(minutes = v.toDouble()) } } }
        "until" -> Field("Until (this server's time)", "The next time the clock says this; tomorrow if it has passed today") {
            Line("wa:" + node.id, w.at, { v -> set("wa:" + node.id) { it.copy(at = v) } }, placeholder = "07:30", mono = true, modifier = Modifier.width(ShortFieldW))
        }
        "command" -> {
            Field("Command", "Run in the run's worktree; the wait is over when it exits 0. E.g. gh run watch --exit-status, curl -fs localhost:4310/health, npm test.") {
                Line("wc:" + node.id, w.command, { v -> set("wc:" + node.id) { it.copy(command = v) } }, placeholder = "gh run watch --exit-status", mono = true)
            }
            Field("Try every (seconds)") { NumField("we:" + node.id, w.every.toInt(), 15, 3600, none = 60) { v -> set("we:" + node.id) { it.copy(every = v.toDouble()) } } }
        }
        "signal" -> Field("Waiting for", "Shown on the live graph. Each run gets a secret URL to POST to; you can also end the wait from the run.") {
            Line("ww:" + node.id, w.what, { v -> set("ww:" + node.id) { it.copy(what = v) } }, placeholder = "The staging deploy to finish")
        }
    }
    if (w.kind == "command" || w.kind == "signal") Field("Give up after (minutes)", "Then it goes down Timed out, so the run never waits forever") {
        NumField("wt:" + node.id, w.timeout.toInt(), 1, 10080, none = 60) { v -> set("wt:" + node.id) { it.copy(timeout = v.toDouble()) } }
    }
    Hint("What came in (the last summary, any note) goes on to whoever is next, with what happened during the wait. Waits survive a restart.")
}

/** The phone's stand-in for dragging from a handle: where each output leads, and Connect. */
@Composable
private fun Connections(st: FactoryEditorState, node: FactoryNode) {
    val f = st.factory
    val outs = FactoryEdit.connectionsOf(f, node)
    val notes = f.edges.filter { it.kind == "note" && it.source == node.id }
    if (outs.isEmpty() && node.type !in FactoryEdit.AGENTS) return
    Column {
        DsSectionHead("Where it goes")
        HLine()
        for ((h, e) in outs) {
            val target = e?.let { x -> f.nodes.firstOrNull { it.id == x.target } }
            // A Finish is changed only where it may lead on (or by the Finish goes to field); elsewhere it stays.
            val canChange = h != "finish" || (st.onward && FactoryEdit.isManagerNode(node))
            Row(
                Modifier.fillMaxWidth().heightIn(min = EditorDimens.BranchRow).then(if (e != null) Modifier.clickable { st.select(EditSel.Edge(e.id)) } else Modifier),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                Text(outLabel(node, h), style = DsType.Meta.copy(color = if (h == "finish") DsColors.Ok else DsColors.T2, fontWeight = FontWeight.Medium), modifier = Modifier.width(LabelW), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    if (target != null) FactoryEdit.nodeName(f, target) else if (h == "out" && node.type == "manager") "Optional" else "Nowhere yet",
                    style = DsType.Desc.copy(color = if (target != null) DsColors.T1 else DsColors.T3), modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
                if (e != null && e.maxRounds > 0) DsTagText("max ${e.maxRounds}")
                if (canChange) DsButton(if (e == null) "Connect" else "Change", { st.startConnect(node.id, h) }, variant = DsButtonVariant.Ghost, small = true)
            }
            HLine()
        }
        if (node.type in FactoryEdit.AGENTS) {
            for (e in notes) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = EditorDimens.BranchRow).clickable { st.select(EditSel.Edge(e.id)) },
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
                ) {
                    Text("Note", style = DsType.Meta.copy(color = DsColors.Warn, fontWeight = FontWeight.Medium), modifier = Modifier.width(LabelW))
                    Text(FactoryEdit.nodeName(f, f.nodes.firstOrNull { it.id == e.target }) + if (e.noteLabel.isNotEmpty()) ": " + e.noteLabel else "", style = DsType.Desc.copy(color = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                }
                HLine()
            }
            Spacer(Modifier.height(DsDimens.S2))
            DsButton("Leave a note for someone", { st.startConnect(node.id, "note") }, variant = DsButtonVariant.Ghost, small = true, icon = "message-square")
        }
    }
}

@Composable
private fun DsTagText(text: String) = mv.obitech.crundi.ui.ds.DsTag(text)

private fun outLabel(n: FactoryNode, h: String) = when (h) { "out" -> "Next"; "note" -> "A note"; else -> FactoryEdit.handleLabel(n, h).ifEmpty { h } }

// ═══ A connection (Inspector.jsx EdgeInspector) ═══

@Composable
private fun EdgeFields(st: FactoryEditorState, edge: FactoryEdge) {
    val f = st.factory
    fun set(key: String = "", fn: (FactoryEdge) -> FactoryEdge) = st.mutate(key) { FactoryEdit.updateEdge(it, edge.id, fn) }
    val src = f.nodes.firstOrNull { it.id == edge.source }
    val dst = f.nodes.firstOrNull { it.id == edge.target }
    val note = edge.kind == "note"
    Hint(FactoryEdit.nodeName(f, src) + (if (!note && src != null && edge.sourceHandle != "out") " (${FactoryEdit.handleLabel(src, edge.sourceHandle)})" else "") + " → " + FactoryEdit.nodeName(f, dst))
    Alerts(st.issuesFor(edge = edge.id))
    // A branch's first connection: the branch is named and removed here (the manager's Branches list leads here).
    val branch = FactoryEdit.branchesOf(src).firstOrNull { it.id == edge.sourceHandle }
    if (branch != null && src != null) {
        Field("Branch", "Starts at ${FactoryEdit.nodeName(f, src)} and comes back to it") {
            Line("br:" + src.id + branch.id, branch.name, { v -> st.mutate("br:" + src.id + branch.id) { FactoryEdit.renameBranch(it, src.id, branch.id, v) } }, placeholder = "Branch")
        }
        DsButton("Remove the branch", { st.mutate { FactoryEdit.removeBranch(it, src.id, branch.id) }; st.selection = EditSel.Node(src.id) }, variant = DsButtonVariant.GhostDanger, small = true, icon = "trash")
    }
    if (note) {
        Hint("A note carries a message, not control: it waits in ${FactoryEdit.nodeName(f, dst)}'s inbox until the flow reaches them")
        Field("What the note is for") { Line("nl:" + edge.id, edge.noteLabel, { v -> set("nl:" + edge.id) { it.copy(noteLabel = v.take(500)) } }, placeholder = "Instructions for reviewers") }
    } else {
        Field("Round limit", "Set it on the connection that goes back round a loop. When it runs out, the Director takes over. Empty means no limit.") {
            NumField("mr:" + edge.id, edge.maxRounds, 0, 100, placeholder = "No limit") { v -> set("mr:" + edge.id) { it.copy(maxRounds = v) } }
        }
        DsCheckbox(edge.requireNote, { v -> set { it.copy(requireNote = v) } }, label = "Require a note on this route")
        if (edge.requireNote) Field("What the note says") { Line("nl:" + edge.id, edge.noteLabel, { v -> set("nl:" + edge.id) { it.copy(noteLabel = v.take(500)) } }, placeholder = "What to change") }
        if (src != null && (edge.sourceHandle != "finish" || (st.onward && FactoryEdit.isManagerNode(src)))) DsButton("Lead it somewhere else", { st.startConnect(src.id, edge.sourceHandle) }, variant = DsButtonVariant.Ghost, small = true, icon = "branch")
    }
}

// ═══ The factory (Inspector.jsx FactorySettings, CrTemplate.jsx), as sections ═══

@Composable
private fun SettingsFields(st: FactoryEditorState) {
    val f = st.factory
    val s = f.settings
    fun set(key: String = "", fn: (FactorySettings) -> FactorySettings) = st.mutate(key) { it.copy(settings = fn(it.settings)) }
    var folded by remember { mutableStateOf(setOf<String>()) }
    @Composable
    fun Section(title: String, content: @Composable ColumnScope.() -> Unit) {
        Column {
            DsSectionHead(title, folded = title in folded, onToggle = { folded = if (title in folded) folded - title else folded + title })
            if (title !in folded) Column(verticalArrangement = Arrangement.spacedBy(EditorDimens.FieldGap), content = content)
        }
    }
    Section("General") {
        Field("Name") { Line("name", f.name, { v -> st.mutate("name") { it.copy(name = v.take(80)) } }) }
        Field("Description", "What this factory is for. /skill-name works here too.") {
            DsTextArea(f.description, { v -> st.mutate("desc") { it.copy(description = v) } }, Modifier.fillMaxWidth(), panel = true, minLines = 3)
            MentionChips(f.description, st)
        }
        Field("Setup command", "Runs in each new worktree before the team starts, e.g. npm ci") {
            Line("setup", s.setupCommand, { v -> set("setup") { it.copy(setupCommand = v.take(500)) } }, placeholder = "npm ci", mono = true)
        }
    }
    if (st.has("crTemplate")) Section("Change request form") { CrTemplateEditor(st) }
    Section("Permissions") {
        Field("Director's permissions", if (s.managerMode == "bypass") "The Director runs unchecked and approves its team's requests itself. Choose this only if you trust it. Some things stay refused: sudo, restarting Crundi, pushing, the server's ports." else "The Director's own actions ask you. It still decides its team's permission requests.") {
            DsSegmented(listOf("Normal: ask me", "Bypass: I trust it"), if (s.managerMode == "bypass") 1 else 0, { i -> set { it.copy(managerMode = if (i == 1) "bypass" else "normal") } }, fill = true, modifier = Modifier.fillMaxWidth())
        }
        if (st.has("teamMode")) {
            Field(
                "The team's permissions",
                if (s.teamMode == "bypass") "The team runs unchecked too: nobody asks for anything, which is fastest. The fixed refusals still apply, but nothing stops them writing outside their worktree, so only for projects you trust them with."
                else if (s.gatekeeper.enabled) "Requests go to the Gatekeeper, which passes the unclear ones to the Director" else "Requests go to the Director, whose decision is final",
            ) {
                DsSegmented(listOf("Ask the Director" + if (s.gatekeeper.enabled) " (Gatekeeper)" else "", "Bypass too"), if (s.teamMode == "bypass") 1 else 0, { i -> set { it.copy(teamMode = if (i == 1) "bypass" else "ask") } }, fill = true, modifier = Modifier.fillMaxWidth())
            }
            if (s.managerMode == "bypass" && s.teamMode != "bypass") {
                DsAlertLine(DsAlertTone.Warn, "You trust the Director with bypass, and it would approve most of its team's requests anyway. Giving the team bypass too saves every one of those round trips.", actionLabel = "Give the team bypass too", onAction = { set { it.copy(teamMode = "bypass") } })
            }
        }
        if (st.has("gatekeeper") && !(st.has("teamMode") && s.teamMode == "bypass")) {
            DsCheckbox(s.gatekeeper.enabled, { v -> set { it.copy(gatekeeper = it.gatekeeper.copy(enabled = v)) } }, label = "A Gatekeeper answers requests first")
            if (s.gatekeeper.enabled) {
                var open by remember { mutableStateOf(false) }
                Field("Gatekeeper model", "A small, cheap model is enough: it follows the Director's policy and passes the unclear requests on, so the Director's own conversation stays on the work") {
                    Box {
                        DsSelectField(FactoryEdit.modelOptions(s.gatekeeper.model, blank = false).firstOrNull { it.first == s.gatekeeper.model }?.second ?: s.gatekeeper.model, { open = true }, open = open)
                        Choices(open, { open = false }, "Gatekeeper model") {
                            for ((k, v) in FactoryEdit.modelOptions(s.gatekeeper.model, blank = false)) ChoiceRow(v, { open = false; set { it.copy(gatekeeper = it.gatekeeper.copy(model = k)) } }, ticked = k == s.gatekeeper.model)
                        }
                    }
                }
            }
        }
    }
    if (!(st.has("teamMode") && s.teamMode == "bypass")) Section("Rules") {
        if (st.has("presets")) Field("Everyone may, without asking", "Each person can have more in their panel") {
            for (p in st.data.presets) DsCheckbox(p.key in s.presets, { v -> set { it.copy(presets = if (v) (it.presets + p.key).distinct() else it.presets - p.key) } }, label = p.label)
        }
        if (st.has("rules")) Field("More rules for everyone", "One per line, Claude Code style: Bash(docker compose up:*), WebFetch(domain:docs.example.com). Too broad or forbidden rules are ignored.") {
            LinesField("rules", s.rules) { v -> set("rules") { it.copy(rules = v) } }
        }
        if (st.has("managerRules")) {
            DsCheckbox(s.managerRules, { v -> set { it.copy(managerRules = v) } }, label = "The Director may set standing rules")
            Hint(if (s.managerRules) "So it is not asked the same thing again and again: a rule it grants applies to that person (or everyone, if it says so) for the rest of the run" else "It answers every request on its own")
        }
    }
    val secretList = st.secretList
    if (secretList != null && st.has("secrets")) Section("Secrets") {
        Hint(FactorySecrets.HINT)
        if (secretList.isEmpty()) Hint("No secrets on this machine yet. Add them under Secrets.")
        for (x in secretList) DsCheckbox(x.id in s.secrets, { v -> set { it.copy(secrets = FactorySecrets.toggle(it.secrets, x.id, v)) } }, label = x.name + if (x.description.isNotBlank()) " · ${x.description}" else "")
        for (gone in FactorySecrets.missing(s.secrets, secretList)) DsAlertLine(DsAlertTone.Warn, "A secret this factory lists no longer exists", actionLabel = "Remove it", onAction = { set { it.copy(secrets = it.secrets - gone) } })
    }
    Section("When done") {
        Field("When the work is done", "Either way it is a single squash commit, and nothing is ever pushed") {
            DsSegmented(listOf("Show me first", "Merge by itself"), if (s.mergeMode == "auto") 1 else 0, { i -> set { it.copy(mergeMode = if (i == 1) "auto" else "ask") } }, fill = true, modifier = Modifier.fillMaxWidth())
        }
        if (s.mergeMode == "auto") Hint("Merged automatically, with Undo")
        if (st.has("autoRecover")) DsCheckbox(s.autoRecover, { v -> set { it.copy(autoRecover = v) } }, label = "Recover by itself after a crash")
    }
    Section("Limits") {
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            Field("Max handoffs", modifier = Modifier.weight(1f)) { NumField("caps1", s.caps.maxHandoffs, 1, 10000, none = 1) { v -> set("caps1") { it.copy(caps = it.caps.copy(maxHandoffs = v)) } } }
            Field("Max minutes", modifier = Modifier.weight(1f)) { NumField("caps2", s.caps.maxMinutes, 1, 10080, none = 1) { v -> set("caps2") { it.copy(caps = it.caps.copy(maxMinutes = v)) } } }
        }
        Hint("When a limit is reached the run waits for you; you can let it carry on")
        if (st.has("tickMinutes")) Field(
            "Director check-in every (minutes)",
            if (s.tickMinutes > 0) "A wake-up every ${s.tickMinutes} minutes, only while the Director is idle; skipped otherwise. Each one is a short Director turn."
            else "Blank: the Director chooses at the start of each run (5 minutes to 24 hours). A wake-up only while it is idle, so it can check on things.",
        ) {
            NumField("tick", s.tickMinutes, 0, 1440, placeholder = "The Director chooses", least = 5, blankZero = true) { v -> set("tick") { it.copy(tickMinutes = v) } }
        }
        if (st.has("workerOfflineMinutes")) {
            val off = s.workerOfflineMinutes ?: 30
            Field("PC offline, move to server after (minutes)", if (off == 0) "0: wait for the PC however long it takes" else "When a PC holding steps has been offline this long, you are told and can move its steps to this server") {
                NumField("pcoff", off, 0, 1440) { v -> set("pcoff") { it.copy(workerOfflineMinutes = v) } }
            }
        }
    }
    if (st.has("limits")) Section("Usage") {
        Hint("Your Claude usage is shared with your own chats. These keep a run inside what you choose; each can also be changed on a running run.")
        val l = s.limits
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            Field("5-hour, pause at %", modifier = Modifier.weight(1f)) { NumField("lim1", l.pauseAt5h, 50, 100, none = 100) { v -> set("lim1") { it.copy(limits = it.limits.copy(pauseAt5h = v)) } } }
            Field("Weekly, pause at %", modifier = Modifier.weight(1f)) { NumField("lim2", l.pauseAtWeek, 50, 100, none = 100) { v -> set("lim2") { it.copy(limits = it.limits.copy(pauseAtWeek = v)) } } }
        }
        if (st.hasLimit("paceOnly")) DsCheckbox(l.paceOnly == true, { v -> set("lim5") { it.copy(limits = it.limits.copy(paceOnly = v)) } }, label = "Pause only when ahead of pace")
        if (l.paceOnly == true && st.hasLimit("paceOnly")) {
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                Field("Always pause at %", "The hard ceiling, whatever the pace", modifier = Modifier.weight(1f)) { NumField("lim6", l.paceCeiling ?: 100, 50, 100, none = 100) { v -> set("lim6") { it.copy(limits = it.limits.copy(paceCeiling = v)) } } }
                Field("Resume when behind pace by", "Points. 0: wait for the reset", modifier = Modifier.weight(1f)) { NumField("lim7", l.paceResumeBehind ?: 0, 0, 50) { v -> set("lim7") { it.copy(limits = it.limits.copy(paceResumeBehind = v)) } } }
            }
            Hint("Past the line above, it keeps going while the window's use is behind the time passed in it (say 85% used with 90% of the 5 hours gone), and pauses once it gets ahead. Paused that way, it carries on at the reset, or sooner once it is as many points behind pace as you set.")
        }
        Hint(if (l.pauseAt5h < 100 || l.pauseAtWeek < 100) "It pauses there and carries on by itself after the window resets, leaving the rest for you" else "At 100% it pauses only when a window is full, and carries on by itself after the reset")
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            Field("People at once", "0: no limit", modifier = Modifier.weight(1f)) { NumField("lim3", l.maxParallel, 0, 20) { v -> set("lim3") { it.copy(limits = it.limits.copy(maxParallel = v)) } } }
            Field("One at a time above %", "Of the 5-hour. 0: off", modifier = Modifier.weight(1f)) { NumField("lim4", l.oneAtATimeAbove, 0, 100) { v -> set("lim4") { it.copy(limits = it.limits.copy(oneAtATimeAbove = v)) } } }
        }
        Hint("Parallel steps beyond the limit wait their turn instead of all running together, which spreads the load. Each person's model is in their panel: a cheaper model for routine roles stretches usage too.")
    }
}

@Composable
private fun CrTemplateEditor(st: FactoryEditorState) {
    val t = st.factory.settings.crTemplate
    val lim = st.data.crLimits
    fun set(key: String = "", fn: (List<CrField>) -> List<CrField>) = st.mutate(key) { it.copy(settings = it.settings.copy(crTemplate = fn(it.settings.crTemplate))) }
    fun move(i: Int, by: Int) = set { a -> val j = i + by; if (j < 0 || j >= a.size) a else a.toMutableList().also { m -> val x = m[i]; m[i] = m[j]; m[j] = x } }
    val isDefault = t.map { it.copy() } == st.data.crTemplate
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Hint("What the person fills in to start a run. The Director gets all of it; every step gets the title, the goal and the \"done\" checks. The title and attachments are always there.")
        t.forEachIndexed { i, sec ->
            Column(Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard).padding(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                    Line("crl" + sec.id, sec.label, { v -> set("crl" + sec.id) { a -> a.mapIndexed { k, x -> if (k == i) x.copy(label = v.take(lim.label)) else x } } }, placeholder = "Section name", modifier = Modifier.weight(1f))
                    DsIconButton("chevron-up", "Move up", { move(i, -1) }, enabled = i > 0)
                    DsIconButton("chevron-down", "Move down", { move(i, 1) }, enabled = i < t.size - 1)
                    DsIconButton("trash", "Remove", { set { a -> a.filterIndexed { k, _ -> k != i } } }, enabled = t.size > 1)
                }
                Line("crh" + sec.id, sec.hint, { v -> set("crh" + sec.id) { a -> a.mapIndexed { k, x -> if (k == i) x.copy(hint = v.take(lim.hint)) else x } } }, placeholder = "Hint: what to write here")
                Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S4)) {
                    DsCheckbox(sec.required, { v -> set { a -> a.mapIndexed { k, x -> if (k == i) x.copy(required = v) else x } } }, label = "Required")
                    DsCheckbox(sec.list, { v -> set { a -> a.mapIndexed { k, x -> if (k == i) x.copy(list = v) else x } } }, label = "A list")
                }
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsButton("Add a section", { set { a -> a + CrField(FactoryEdit.genId("s"), "New section", "", false, false) } }, small = true, icon = "plus", enabled = t.size < lim.sections)
            if (!isDefault && st.data.crTemplate.isNotEmpty()) DsButton("Back to the default", { set { st.data.crTemplate } }, variant = DsButtonVariant.Ghost, small = true)
        }
    }
}

// ═══ Issues (3.3.7) ═══

@Composable
private fun ColumnScope.IssuesPanel(v: FactoryValidation, onPick: (FactoryIssue) -> Unit) {
    val all = v.errors.map { it to true } + v.warnings.map { it to false }
    Text(if (v.ok) "Ready to run" else "${v.errors.size} to fix", style = DsType.Label.copy(color = if (v.ok) DsColors.Ok else DsColors.T1))
    when {
        v.ok && all.isEmpty() -> Hint("Every path can finish, every loop has a limit, every answer is wired")
        v.ok -> Hint("It can run. The warnings below are worth a look.")
        else -> Hint("It is saved as a draft and cannot run until these are fixed. Tap one to go to it.")
    }
    Column {
        for ((i, err) in all) DsListRow(
            i.message, sub = i.fix.ifEmpty { null }, divider = true,
            lead = { DsIcon(if (err) "alert-circle" else "alert-triangle", size = DsPlanningDimens.LrowLeadIcon, tint = if (err) DsColors.Bad else DsColors.Warn) },
            onClick = { onPick(i) },
        )
    }
    Hint("Checked by the server each time the factory saves")
}

// ═══ The phone: the read view (O1, 3.3.8) ═══

@Composable
private fun ReadView(st: FactoryEditorState, onBack: () -> Unit, onReload: (FactoryEditorState) -> Unit, onRetry: (FactoryEditorState) -> Unit, actions: EditorActions) {
    val f = st.factory
    var more by remember { mutableStateOf(false) }
    var folds by remember { mutableStateOf(setOf<String>()) }
    val open = st.readOpen
    fun toggle(id: String) { st.readOpen = if (id in open) open - id else open + id }
    val rows = remember(f) { st.treeRows() }
    val groups = remember(f) { FactoryEdit.teamGroups(f) }
    val line = remember(f) { readLine(f) }
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsDimens.HRow).drawBehind {
                val h = DsDimens.Hairline.toPx()
                drawLine(DsColors.Line, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h)
            }.padding(start = DsDimens.S4, end = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            DsIcon("factory", size = DsPlanningDimens.CrumbIcon, tint = DsColors.T3)
            Text(f.name.ifEmpty { "Untitled factory" }, style = DsType.PhTitlePhone.copy(color = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            DsIconButton("more", "More", { more = true }, open = more)
            DsIconButton("x", "Close", onBack)
        }
        SaveBanners(st, onReload, onRetry)
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S4, vertical = DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Text(line, style = DsType.Meta.copy(color = DsColors.T3), modifier = Modifier.weight(1f))
                Text(saveWords(st), style = DsType.Meta.copy(color = DsColors.T3), maxLines = 1)
            }
            // Ready or Draft, and the issues pill, which opens the Issues (the factory page's, kept: UAT F179).
            val v = st.validation
            FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1), itemVerticalAlignment = Alignment.CenterVertically) {
                FactoryReadyPill(v.ok, v.errors.size)
                DsIssuesPill(v.errors.size, v.warnings.size, { st.readOpen = open + "issues" })
            }
            if (f.description.isNotEmpty()) Text(f.description, style = DsType.Hint)
            Column {
                // The tree's own hairline over its first row stands for the head's.
                DsSectionHead("The flow", count = rows.size.toString(), folded = "tree" !in open, onToggle = { toggle("tree") })
                if ("tree" in open) {
                    if (rows.isNotEmpty()) DsTree(
                        treeItems(rows, folds),
                        onToggle = { item -> folds = if (item.key in folds) folds - item.key else folds + item.key },
                        onOpen = { item ->
                            val n = rows.firstOrNull { it.id == item.key }?.target?.nodeId?.let { id -> f.nodes.firstOrNull { it.id == id } } ?: return@DsTree
                            // Its sheet over the read view (the web's onStep); select() would switch to the editor.
                            st.selection = EditSel.Node(n.id); st.stepSheet = n.id
                        },
                    )
                    else Text("No Director's node yet: Edit the flow to draw it", style = DsType.Hint, modifier = Modifier.padding(top = DsDimens.S2))
                }
            }
            Column {
                DsSectionHead("Team", count = f.roster.size.toString(), folded = "team" !in open, onToggle = { toggle("team") })
                if ("team" in open) {
                    for (g in groups) for (p in g.people) {
                        val mgr = p.id != FactoryEdit.MANAGER_ID && FactoryEdit.managerNodeOf(f, p.id) != null
                        DsListRow(
                            FactoryEdit.shownName(p).ifEmpty { "Unnamed" }, divider = true,
                            sub = listOf(
                                when { p.id == FactoryEdit.MANAGER_ID -> "Director"; mgr -> "Manager of " + p.department.orEmpty().ifEmpty { FactoryEdit.shownName(p) }; else -> g.name },
                                FactoryEdit.modelLabel(p.model, p.effort),
                            ).joinToString(", "),
                            lead = { DsIcon(if (p.id == FactoryEdit.MANAGER_ID || mgr) "crown" else "user", size = DsPlanningDimens.LrowLeadIcon, tint = if (p.id == FactoryEdit.MANAGER_ID) DsColors.Warn else if (mgr) DsColors.Accent else DsColors.T3) },
                            trailing = {
                                if (st.personHasError(p.id)) DsStatusDot(DsDotKind.Bad, label = "Has an error")
                                DsIcon("chevron-right", size = DsPlanningDimens.LrowLeadIcon, tint = DsColors.T3)
                            },
                            onClick = { st.personSheet = p.id },
                        )
                    }
                    DryAddNote(st)
                    AddPerson(st, Modifier.padding(top = DsDimens.S2))
                }
            }
            val all = v.errors.map { it to true } + v.warnings.map { it to false }
            Column {
                DsSectionHead("Issues", count = all.size.toString(), folded = "issues" !in open, onToggle = { toggle("issues") })
                if ("issues" in open) {
                    if (all.isEmpty()) Text("Ready to run: every path can finish, every loop has a limit, every answer is wired", style = DsType.Hint, modifier = Modifier.padding(top = DsDimens.S2))
                    for ((i, err) in all) DsListRow(
                        i.message, sub = i.fix.ifEmpty { null }, divider = true,
                        lead = { DsIcon(if (err) "alert-circle" else "alert-triangle", size = DsPlanningDimens.LrowLeadIcon, tint = if (err) DsColors.Bad else DsColors.Warn) },
                        onClick = { st.pick(i) },
                    )
                    if (all.isNotEmpty()) Text("Checked by the server each time the factory saves", style = DsType.Hint, modifier = Modifier.padding(top = DsDimens.S2))
                }
            }
        }
        Box(
            Modifier.fillMaxWidth().drawBehind {
                val h = DsDimens.Hairline.toPx()
                drawLine(DsColors.Line, Offset(0f, h / 2), Offset(size.width, h / 2), h)
            }.padding(horizontal = DsDimens.S4, vertical = DsDimens.S2),
        ) { DsButton("Edit the flow", { st.phoneEdit = true }, modifier = Modifier.fillMaxWidth(), icon = "pencil") }
    }
    if (more) DsBottomSheet({ more = false }, title = f.name.ifEmpty { "Factory" }) {
        DsSheetRow("pencil", "Edit the flow", { more = false; st.phoneEdit = true })
        DsSheetRow("play", "Start a factory", { more = false; actions.onStart() }, enabled = st.validation.ok, description = if (st.validation.ok) null else "Fix the ${st.validation.errors.size} error${if (st.validation.errors.size == 1) "" else "s"} first")
        DsSheetRow("history", "Runs", { more = false; st.side = SideView.Runs; st.settingsSheet = true }, value = actions.runs.size.toString(), mono = true)
        DsSheetRow("copy", "Duplicate", { more = false; actions.onDuplicate() })
        DsSheetRow("download", "Export", { more = false; actions.onExport() })
        DsSheetRow("sliders", "Settings", { more = false; st.side = SideView.Inspect; st.settingsSheet = true })
        DsSheetRow("trash", "Delete", { more = false; actions.onDelete() }, danger = true)
    }
    st.personSheet?.let { id ->
        val p = f.roster.firstOrNull { it.id == id }
        if (p == null) st.personSheet = null
        else DsBottomSheet({ st.personSheet = null }) {
            Column(Modifier.padding(horizontal = DsDimens.SheetRowPadH).padding(bottom = DsDimens.S4), verticalArrangement = Arrangement.spacedBy(EditorDimens.FieldGap)) {
                val own = f.nodes.firstOrNull { it.type == "manager" && FactoryEdit.rosterOfNode(it) == p.id }
                SelHead(st, p, own, null, onClose = { st.personSheet = null }, bare = true)
                DryHeld(st) { PersonFields(st, p, own) }
            }
        }
    }
    st.stepSheet?.let { id ->
        val n = f.nodes.firstOrNull { it.id == id }
        if (n == null) st.stepSheet = null
        else {
            val p = n.takeIf { it.type in FactoryEdit.AGENTS }?.let { x -> f.roster.firstOrNull { it.id == FactoryEdit.rosterOfNode(x) } }
            val close = { st.stepSheet = null; st.selection = null }
            DsBottomSheet(close) {
                Column(Modifier.padding(horizontal = DsDimens.SheetRowPadH).padding(bottom = DsDimens.S4), verticalArrangement = Arrangement.spacedBy(EditorDimens.FieldGap)) {
                    SelHead(st, p, n, null, onClose = close, bare = true)
                    DryHeld(st) { if (p != null) PersonFields(st, p, n) else NodeFields(st, n) }
                }
            }
        }
    }
    if (st.settingsSheet) DsBottomSheet({ st.settingsSheet = false; st.side = SideView.Inspect }, title = when (st.side) { SideView.Runs -> "Runs"; SideView.DryRun -> "Dry run"; else -> "Settings" }, description = if (st.side == SideView.DryRun) dryRunRole(st.dry) else null) {
        Column(Modifier.padding(horizontal = DsDimens.SheetRowPadH).padding(bottom = DsDimens.S4), verticalArrangement = Arrangement.spacedBy(EditorDimens.FieldGap)) {
            when (st.side) {
                SideView.Runs -> RunsPanel(actions)
                SideView.DryRun -> DryRunPanel(st, actions)
                else -> DryHeld(st) { SettingsFields(st) }
            }
        }
    }
}

/** The read view's line: "1 department, 7 people, 9 steps · version 4" (the version once it has been saved). */
internal fun readLine(f: Factory): String {
    fun plural(n: Int, one: String, many: String) = "$n ${if (n == 1) one else many}"
    val depts = FactoryEdit.departments(f).size
    val steps = f.nodes.count { it.type != "start" && it.type != "end" }
    return listOfNotNull(if (depts > 0) plural(depts, "department", "departments") else null, plural(f.roster.size, "person", "people"), plural(steps, "step", "steps")).joinToString(", ") +
        if (f.version > 0) " · version ${f.version}" else ""
}

/** The tree's rows as DsTree items, the folded ones' children left out. */
internal fun treeItems(rows: List<ViewRow>, folded: Set<String>): List<DsTreeItem> {
    val parents = rows.map { it.parent }.toSet()
    val hidden = HashSet<String>()
    val out = mutableListOf<DsTreeItem>()
    for (r in rows) {
        if (r.parent in hidden || r.parent in folded) { hidden.add(r.id); continue }
        val dept = r.kind == "department"
        out.add(DsTreeItem(
            r.id, r.name, level = r.level, icon = r.icon.ifEmpty { null },
            iconTint = when (r.kind) { "director" -> DsColors.Warn; "department", "manager" -> DsColors.Accent; else -> null },
            kind = r.k.ifEmpty { null }, sub = r.sub.ifEmpty { null }, subWarn = r.subTone == "warn", dept = dept,
            inFrame = rows.firstOrNull { it.id == r.parent }?.kind == "department",
            children = r.id in parents, open = r.id !in folded,
        ))
    }
    return out
}

// ═══ The phone: the canvas editor (Edit the flow) ═══

@Composable
private fun PhoneEditor(st: FactoryEditorState, onBack: () -> Unit, onReload: (FactoryEditorState) -> Unit, onRetry: (FactoryEditorState) -> Unit, actions: EditorActions) {
    val folds = rememberFrameFolds(st.factory.id)
    var more by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsDimens.HRow).drawBehind {
                val h = DsDimens.Hairline.toPx()
                drawLine(DsColors.Line, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h)
            }.padding(horizontal = DsDimens.S2),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) {
            DsIconButton("chevron-left", "Back to the factory", onBack)
            Column(Modifier.weight(1f)) {
                Text(st.factory.name.ifEmpty { "Untitled factory" }, style = DsType.Label.copy(color = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(saveWords(st), style = DsType.Meta.copy(color = DsColors.T3), maxLines = 1)
            }
            DsIconButton("undo", "Undo", { st.undo() }, enabled = st.canUndo)
            DsIconButton("redo", "Redo", { st.redo() }, enabled = st.canRedo)
            DsIconButton("more", "More", { more = true }, open = more)
        }
        SaveBanners(st, onReload, onRetry)
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val sheet = maxHeight * EditorDimens.PhoneSheet
            // The Dry run's tab (Editor.jsx): the canvas fits in the room above its sheet, where the holder marks show,
            // and fits the whole screen again when it closes (F204).
            val dry = st.tab == EditorTab.DryRun
            var wasDry by remember { mutableStateOf(dry) }
            LaunchedEffect(dry) { if (dry != wasDry) { wasDry = dry; st.fitKey++ } }
            Column(Modifier.fillMaxSize()) {
                EditorCanvas(st, folds, Modifier.weight(1f).fillMaxWidth())
                val tab = st.tab
                if (tab != null) Column(Modifier.fillMaxWidth().height(sheet).background(DsColors.Bg1)) {
                    HLine()
                    Tabs(st, open = true)
                    HLine()
                    Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = EditorDimens.PanelPadH, vertical = EditorDimens.PanelPadV), verticalArrangement = Arrangement.spacedBy(EditorDimens.FieldGap)) {
                        when (tab) {
                            EditorTab.Add -> PhoneAdd(st)
                            EditorTab.Team -> PhoneTeam(st)
                            EditorTab.Issues -> IssuesPanel(st.validation) { st.pick(it) }
                            EditorTab.Edit -> PhoneEdit(st)
                            EditorTab.DryRun -> {
                                // Its head says the handoffs (the one count, F192).
                                Text(dryRunRole(st.dry), style = DsType.Meta.copy(color = DsColors.T3))
                                DryRunPanel(st, actions)
                            }
                        }
                        Spacer(Modifier.height(DsDimens.S6))
                    }
                } else Column(Modifier.fillMaxWidth().background(DsColors.Bg1).navigationBarsPadding()) {
                    HLine()
                    Tabs(st, open = false)
                }
            }
        }
    }
    if (more) DsBottomSheet({ more = false }, title = st.factory.name.ifEmpty { "Factory" }) {
        DsSheetRow("layers", "Tidy the layout", { more = false; tidy(st) }, description = st.dryWhy, unavailable = st.dryWhy != null)
        DsSheetRow("fit", "Fit to the screen", { more = false; st.fitKey++ })
        if (FactoryEdit.departments(st.factory).isNotEmpty()) {
            DsSheetRow("max", "Open all departments", { more = false; folds.openAll() })
            DsSheetRow("min", "Close all departments", { more = false; folds.closeAll(FactoryEdit.departments(st.factory).keys) })
        }
        DsSheetRow("flask", "Dry run", { more = false; st.tab = EditorTab.DryRun })
        DsSheetRow("check", "Save now", { more = false; actions.onSaveNow() }, enabled = st.dirty || st.save == SaveState.Error)
        DsSheetRow("play", "Start a factory", { more = false; actions.onStart() }, enabled = st.validation.ok)
    }
    if (st.settingsSheet) DsBottomSheet({ st.settingsSheet = false; st.side = SideView.Inspect }, title = "Runs") {
        Column(Modifier.padding(horizontal = DsDimens.SheetRowPadH).padding(bottom = DsDimens.S4), verticalArrangement = Arrangement.spacedBy(EditorDimens.FieldGap)) {
            RunsPanel(actions)
        }
    }
}

/** The phone bar (closed) or the sheet's tabs (open), as the web's ff-phonebar and ff-tabs. */
@Composable
private fun Tabs(st: FactoryEditorState, open: Boolean) {
    Row(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S1, vertical = DsDimens.S1), verticalAlignment = Alignment.CenterVertically) {
        for (t in EditorTab.entries) {
            val bad = t == EditorTab.Issues && !st.validation.ok
            val on = open && st.tab == t
            val color = when { bad -> DsColors.Bad; on -> DsColors.T1; else -> DsColors.T3 }
            Column(
                Modifier.weight(1f).background(if (on) DsColors.Bg3 else Color.Transparent, DsDimens.ShapeCtl).clickable { st.tab = t }.padding(vertical = DsDimens.S1),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S05),
            ) {
                DsIcon(if (t == EditorTab.Issues && bad) "alert-circle" else t.icon, size = DsDimens.IconSheet, tint = color)
                Text(if (t == EditorTab.Issues && bad) "Fix ${st.validation.errors.size}" else t.label, style = DsType.Meta.copy(color = color, fontWeight = if (on) FontWeight.Medium else FontWeight.Normal))
            }
        }
        if (open) DsIconButton("x", "Close", { st.tab = null })
    }
}

/** The phone's Add sheet (Palette.jsx): a step for each person, then the flow's items. */
@Composable
private fun ColumnScope.PhoneAdd(st: FactoryEditorState) {
    val people = st.factory.roster.filter { it.id != FactoryEdit.MANAGER_ID && it.role != "manager" }
    val why = st.dryWhy
    DryAddNote(st)
    Column {
        DsSectionHead("People")
        for (r in people) PaletteRow("user", r.name.ifEmpty { "Unnamed" }, why = why) { st.add("employee:" + r.id) }
        if (st.branches) for (r in FactoryEdit.managersWithoutNode(st.factory)) PaletteRow("crown", r.name.ifEmpty { "Unnamed" }, right = "Manager: its node", why = why) { st.placeManager(r.id) }
        PaletteRow("plus", "Someone new", why = why) { st.add("employee:") }
    }
    Column {
        DsSectionHead("Flow")
        PaletteRow("decide", "Yes or no question", why = why) { st.add("decision:yesno") }
        PaletteRow("decide", "Pick one", why = why) { st.add("decision:one") }
        PaletteRow("decide", "Pick any (parallel)", right = "Comes with its Join", why = why) { st.add("decision:many") }
        PaletteRow("join", "Join", why = why) { st.add("join") }
        PaletteRow("ask", "Ask me", why = why) { st.add("ask") }
        PaletteRow("wait", "Wait", right = "A time, a command, a signal", why = why) { st.add("wait") }
    }
    Hint("Tap to add it in the middle of the view. Long-press a step and drag to move it; long-press and let go to connect it to the next step, or to leave a note for someone. Tap a connection's dot to change it.")
}

/** The phone's Team sheet: the tree, and a person's fields once one is picked. */
@Composable
private fun ColumnScope.PhoneTeam(st: FactoryEditorState) {
    val f = st.factory
    val r = f.roster.firstOrNull { it.id == st.rosterSel }
    if (r == null) {
        DryAddNote(st)
        Column {
            DsSectionHead(if (st.rosterAddTo != null) "Someone for this step" else "Team", count = f.roster.size.toString())
            TeamTree(st, small = false) { id ->
                val to = st.rosterAddTo
                if (to != null) { st.mutate { FactoryEdit.updateNode(it, to) { n -> n.copy(employeeId = id) } }; st.rosterAddTo = null }
                st.rosterSel = id
            }
            AddPerson(st, Modifier.padding(top = DsDimens.S2))
        }
        return
    }
    val own = f.nodes.firstOrNull { it.type == "manager" && FactoryEdit.rosterOfNode(it) == r.id }
    SelHead(st, r, own, null, onClose = null, onBack = { st.rosterSel = null; st.rosterAddTo = null }, bare = true)
    DryHeld(st) { PersonFields(st, r, own) }
}

/** The phone's Edit sheet: what is selected, else the factory's settings. */
@Composable
private fun ColumnScope.PhoneEdit(st: FactoryEditorState) {
    val f = st.factory
    val node = (st.selection as? EditSel.Node)?.let { s -> f.nodes.firstOrNull { it.id == s.id } }
    val edge = (st.selection as? EditSel.Edge)?.let { s -> f.edges.firstOrNull { it.id == s.id } }
    val person = node?.takeIf { it.type in FactoryEdit.AGENTS }?.let { n -> f.roster.firstOrNull { it.id == FactoryEdit.rosterOfNode(n) } }
    SelHead(st, person, node, edge, onClose = if (node != null || edge != null) ({ st.selection = null; st.tab = null }) else null, bare = true)
    DryHeld(st) {
        when {
            person != null -> PersonFields(st, person, node)
            node != null -> NodeFields(st, node)
            edge != null -> EdgeFields(st, edge)
            else -> SettingsFields(st)
        }
    }
}

/** While connecting: which output, and how to finish. */
@Composable
private fun ConnectBar(st: FactoryEditorState, c: Pair<String, String>, modifier: Modifier) {
    val f = st.factory
    val n = f.nodes.firstOrNull { it.id == c.first } ?: return
    Column(
        modifier.padding(DsDimens.S3).fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Accent, DsDimens.ShapeCard).padding(DsDimens.S3),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Connect “${FactoryEdit.nodeName(f, n)}”", style = DsType.Label.copy(color = DsColors.T1), modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
            DsButton("Cancel", { st.connect = null }, variant = DsButtonVariant.Ghost, small = true)
        }
        val outs = st.outputsFor(n).filter { it != "finish" || (st.onward && FactoryEdit.isManagerNode(n)) || c.second == "finish" }
        if (outs.size > 1) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            for (h in outs) Box(Modifier.clickable { st.connect = c.first to h }) { DsPill(outLabel(n, h), edge = h == c.second, off = h != c.second) }
        }
        Text(
            when {
                c.second == "note" -> "Tap the person the note is for"
                c.second == "finish" && st.onward && FactoryEdit.isManagerNode(n) -> "Tap where its Finish goes: its manager, or a step of that manager's branch"
                else -> "Tap the step it leads to"
            },
            style = DsType.Hint,
        )
    }
}

// ═══ Fields (fields.jsx), on the design system's ═══

@Composable
private fun Field(label: String, hint: String? = null, modifier: Modifier = Modifier.fillMaxWidth(), content: @Composable ColumnScope.() -> Unit) {
    Column(modifier) {
        mv.obitech.crundi.ui.ds.DsFieldLabel(label)
        content()
        if (hint != null) Hint(hint, Modifier.padding(top = DsDimens.S1))
    }
}

@Composable
private fun Hint(text: String, modifier: Modifier = Modifier) = Text(text, style = DsType.Meta.copy(color = DsColors.T3), modifier = modifier)

/** Every inline warning of a person or a step, as alert lines (errors first). */
@Composable
private fun Alerts(issues: List<Pair<FactoryIssue, Boolean>>) {
    for ((i, err) in issues.distinctBy { it.first.message }.sortedBy { if (it.second) 0 else 1 }) {
        DsAlertLine(if (err) DsAlertTone.Bad else DsAlertTone.Warn, i.message + if (i.fix.isNotEmpty()) " " + i.fix else "", icon = if (err) "alert-circle" else "alert-triangle")
    }
}

/** A line of text, 32 high; what is typed stays as typed while it is typed. */
@Composable
private fun Line(key: String, value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier.fillMaxWidth(), placeholder: String = "", mono: Boolean = false) {
    DsSmallField(value, onChange, modifier, placeholder = placeholder, mono = mono, height = DsPlanningDimens.Field32)
}

/**
 * A box whose value is cleaned as it is typed (the web's typed.js): while it is typed in, what was typed stands and
 * the factory has the clean value; on leaving, the box shows the clean one. A value from elsewhere (undo) shows at once.
 */
internal object Typed {
    /** A number box's text as its value: emptied, [none]; else held to [min] to [max], and at least [least] when above 0. */
    fun number(text: String, min: Int, max: Int, none: Int = 0, least: Int = 0): Int {
        if (text.isBlank()) return none
        val n = (text.trim().toIntOrNull() ?: 0).coerceIn(min, max)
        return if (n > 0) maxOf(least, n) else n
    }
    /** One item a line. */
    fun lines(text: String): List<String> = text.split('\n').map { it.trim() }.filter { it.isNotEmpty() }
}

/** [Typed] as a box's text and its two callbacks. */
@Composable
private fun <T> typedBox(key: String, value: T, clean: (String) -> T, show: (T) -> String, onChange: (T) -> Unit): Triple<String, (String) -> Unit, Modifier> {
    var typed by remember(key) { mutableStateOf<String?>(null) }
    val shown = typed?.takeIf { clean(it) == value } ?: show(value)
    return Triple(shown, { t -> typed = t; onChange(clean(t)) }, Modifier.onFocusChanged { if (!it.hasFocus) typed = null })
}

/** A whole number, as the web's Num: [none] is what an emptied box is, [least] the smallest above 0 (0 is "none" there). */
@Composable
internal fun NumField(key: String, value: Int, min: Int, max: Int, placeholder: String = "", none: Int = 0, least: Int = 0, blankZero: Boolean = false, onChange: (Int) -> Unit) {
    val (text, type, leaving) = typedBox(key, value, { Typed.number(it, min, max, none, least) }, { if (blankZero && it == 0) "" else it.toString() }, onChange)
    DsSmallField(
        text, { v -> type(v.filter { it.isDigit() }.take(6)) },
        leaving.width(ShortFieldW), placeholder = placeholder, mono = true, keyboard = KeyboardOptions(keyboardType = KeyboardType.Number), height = DsPlanningDimens.Field32,
    )
}

/**
 * Where a chat runs, as the web's RunsOnField: a PC's name typed, or one of
 * the owner's PCs tapped ([workers], when known); '' = this server (or, on a
 * step, as its person).
 */
@Composable
private fun RunsOnField(key: String, value: String, workers: List<mv.obitech.crundi.api.model.Worker>?, placeholder: String, hint: String, label: String = "Runs on", onChange: (String) -> Unit) {
    val known = workers?.firstOrNull { value.isNotEmpty() && (it.id == value || it.name.equals(value, ignoreCase = true)) }
    val note = when {
        value.isNotEmpty() && workers != null && known == null -> "No PC of yours is called that; it runs on this server until one is"
        known != null && !known.online -> "${known.name} is offline now; its steps wait for it"
        else -> ""
    }
    // The field's hint, then what the name says about that PC (fields.jsx RunsOnField).
    Field(label, listOf(hint, note).filter { it.isNotEmpty() }.joinToString(" ")) {
        Line(key, value, { v -> onChange(v.take(80)) }, placeholder = placeholder)
        if (!workers.isNullOrEmpty()) {
            Spacer(Modifier.height(DsDimens.S2))
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                val chosen = known?.name?.ifEmpty { known.id } ?: if (value.isEmpty()) "" else "\u0000"
                Box(Modifier.fieldTap { onChange("") }) { DsPill(placeholder, edge = chosen == "", off = chosen != "") }
                for (w in workers) {
                    val n = w.name.ifEmpty { w.id }
                    Box(Modifier.fieldTap { onChange(n) }) { DsPill(n + if (w.online) "" else " (offline)", edge = chosen == n, off = chosen != n, icon = "cpu") }
                }
            }
        }
    }
}

/** A comma separated list (skills, tool rules). */
@Composable
private fun TextListField(key: String, value: List<String>, placeholder: String, mono: Boolean = false, stripSlash: Boolean = false, onChange: (List<String>) -> Unit) {
    val (text, type, leaving) = typedBox(key, value, { FactoryEdit.splitList(it, stripSlash) }, { it.joinToString(", ") }, onChange)
    Line(key, text, type, leaving.fillMaxWidth(), placeholder = placeholder, mono = mono)
}

/** One per line (the factory's rules). */
@Composable
internal fun LinesField(key: String, value: List<String>, onChange: (List<String>) -> Unit) {
    val (text, type, leaving) = typedBox(key, value, Typed::lines, { it.joinToString("\n") }, onChange)
    DsTextArea(text, type, leaving.fillMaxWidth(), panel = true, mono = true, minLines = 3)
}

/** Decision options, Ask me replies: a label each, remove (down to [min]), add. */
@Composable
private fun ChoiceList(items: List<Option>, min: Int, addLabel: String, onChange: (List<Option>) -> Unit, onRemove: (String) -> Unit, onAdd: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        items.forEachIndexed { i, it ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                Line("opt:" + it.id, it.label, { v -> onChange(items.map { x -> if (x.id == it.id) x.copy(label = v.take(120)) else x }) }, placeholder = "Choice ${i + 1}", modifier = Modifier.weight(1f))
                DsIconButton("x", "Remove", { onRemove(it.id) }, enabled = items.size > min)
            }
        }
        DsButton(addLabel, onAdd, variant = DsButtonVariant.Ghost, small = true, icon = "plus")
    }
}

/** The skills a text names, marked when this machine does not have them (fields.jsx SkillText's chips): a check, or alert-triangle with the reason. */
@Composable
private fun MentionChips(text: String, st: FactoryEditorState) {
    val names = FactoryEdit.findMentions(text)
    if (names.isEmpty()) return
    Spacer(Modifier.height(DsDimens.S2))
    FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        for (n in names) {
            val known = st.skillNames.isEmpty() || n in st.skillNames
            DsPill("/$n", mono = true, edge = known, off = !known, icon = if (known) "check" else "alert-triangle")
        }
    }
    if (names.any { st.skillNames.isNotEmpty() && it !in st.skillNames }) Hint("Marked: not installed for all projects. It will need to exist in the project you run this in.", Modifier.padding(top = DsDimens.S1))
}

// ═══ Choices: a menu beside the field on a wider screen, a sheet on the phone ═══

/** A field's choices: [DsMenu] under it on a wider screen, a [DsBottomSheet] on the phone (the design system's rule). */
@Composable
private fun Choices(open: Boolean, onDismiss: () -> Unit, title: String, description: String? = null, note: String? = null, content: @Composable ColumnScope.() -> Unit) {
    if (!open) return
    val phone = dsPhone()
    androidx.compose.runtime.CompositionLocalProvider(LocalChoicesPhone provides phone) {
        if (phone) DsBottomSheet(onDismiss, title = title, description = description) {
            content()
            if (note != null) DsSheetNote(note)
        }
        else if (note != null) DsMenu(true, onDismiss, note = note, title = title, description = description, content = content)
        else DsMenu(true, onDismiss, title = title, description = description, content = content)
    }
}

private val LocalChoicesPhone = androidx.compose.runtime.staticCompositionLocalOf { false }

@Composable
private fun ChoiceRow(title: String, onClick: () -> Unit, icon: String? = null, ticked: Boolean? = null, mono: Boolean = false, description: String? = null, value: String? = null, why: String? = null) {
    if (LocalChoicesPhone.current) DsSheetRow(icon, title, onClick, ticked = ticked, monoTitle = mono, description = why ?: description, value = value, unavailable = why != null)
    else DsMenuItem(title, onClick, icon = icon, selected = ticked, monoTitle = mono, description = why ?: description, unavailable = why != null,
        trailing = value?.let { v -> { Text(v, style = DsType.Meta.copy(color = DsColors.T3), maxLines = 1, softWrap = false) } })
}

/** A line between a menu's groups (a sheet's rows keep their own hairlines). */
@Composable
private fun Separator() { if (!LocalChoicesPhone.current) DsMenuSeparator() }

@Composable
private fun Group(text: String) {
    if (LocalChoicesPhone.current) mv.obitech.crundi.ui.ds.DsSheetGroup(text) else { DsMenuSeparator(); Text(text, style = DsType.Meta.copy(color = DsColors.T3), modifier = Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S1)) }
}

// ─── Its own sizes ───

/** A field that holds a time or a number. */
private val ShortFieldW = 120.dp
/** A connection's name, so the lines after them start together. */
private val LabelW = 76.dp
