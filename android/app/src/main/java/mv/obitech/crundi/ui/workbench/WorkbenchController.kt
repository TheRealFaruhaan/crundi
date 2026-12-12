package mv.obitech.crundi.ui.workbench

import mv.obitech.crundi.api.str
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.ui.components.errorText
import mv.obitech.crundi.ui.shell.Host

/**
 * The workbench of one project: its layout, its panel cells and launchers,
 * which pane is in use and which is full screen. One per project, made by
 * [rememberWorkbench] in CrundiApp and shared through [LocalWorkbench], so
 * the "+" beside the Workbench tab and the Workbench itself act on the same.
 *
 * The server's panes (chats, terminals, parked) come and go with the live
 * state; [sync] keeps the layout in step, as the web's mosaicSync does.
 */
class WorkbenchController(
    val project: String?,
    private val store: WorkbenchStore,
    private val api: CrundiClient?,
    private val scope: CoroutineScope,
    private val host: Host,
) : WorkbenchActions {
    var tree by mutableStateOf(project?.let { store.tree(it) } ?: Mosaic.leaf(null)); private set
    var cells by mutableStateOf(project?.let { store.cells(it) }.orEmpty()); private set
    var pending by mutableStateOf(project?.let { store.pending(it) }.orEmpty()); private set
    var layout by mutableStateOf(store.layout); private set
    /** The first pane state has arrived: until then the route shows loading (or why it is not coming), not an empty launcher. */
    var loaded by mutableStateOf(false); private set
    var focused by mutableStateOf<String?>(null); private set
    var full by mutableStateOf<String?>(null); private set
    /** A pane asking for its name to be changed (the route shows the dialog). */
    var renaming by mutableStateOf<PaneView?>(null)
    /** Something that went wrong, for the route to show once. */
    var notice by mutableStateOf<String?>(null)
    /** Which column to bring into view (a pane was just added); the screen takes it and clears it. */
    var reveal by mutableStateOf<String?>(null)
    val fontScales = mutableStateMapOf<String, Float>()
    /** Launchers working, and why one failed. */
    val launching = mutableStateMapOf<String, Boolean>()
    val launchErrors = mutableStateMapOf<String, String>()
    /** Panes resuming. */
    val resuming = mutableStateMapOf<String, Boolean>()
    /** Which way each is coming back (resume, compact, new), for the button's label. */
    val resumingMode = mutableStateMapOf<String, String>()
    /** Bumped to reload a panel (the header's Refresh). */
    val refreshes = mutableStateMapOf<String, Int>()

    // State, so a pane changing on the server (put to sleep, resumed) redraws the
    // workbench by itself; as a plain field it showed only after something else
    // changed, e.g. pressing Resume a second time.
    private var serverPanes by mutableStateOf<List<mv.obitech.crundi.api.model.Pane>>(emptyList())
    /** Panes just made here, kept in the layout until the server lists them. */
    private val grace = HashMap<String, Long>()

    private fun save() { project ?: return; store.setTree(project, tree); store.setCells(project, cells); store.setPending(project, pending) }

    /**
     * Panels Claude put in the workbench, or that were picked into a Panel pane
     * (the server's "cell" place). Which exist is the server's knowledge, so
     * they come from its list, not from what this phone saved (the web's
     * widgetCellIds). Each is a pane of its own.
     */
    private var widgetCells by mutableStateOf<List<WbCell>>(emptyList())
    private var lastState: ServerState? = null

    fun setWidgets(list: List<mv.obitech.crundi.api.model.Widget>) {
        widgetCells = list.filter { mv.obitech.crundi.ui.panels.placeOf(it) == "cell" }
            .map { WbCell("widget-" + it.id, PaneKind.Panel, mapOf("widgetId" to it.id, "title" to it.title.ifEmpty { "Panel" })) }
        sync(lastState)
    }

    /**
     * A Panel pane's chooser picked [widgetId]: the chooser hands its place in
     * the layout to that panel's own pane, as the web's applyWidgetPickSwaps.
     */
    fun swapPicker(pickerKey: String, widgetId: String) {
        val key = "w:widget-$widgetId"
        val leaf = tree.leafOf(pickerKey)
        cells = cells.filter { it.key != pickerKey }
        if (!widgetCells.any { it.key == key }) widgetCells = widgetCells + WbCell("widget-$widgetId", PaneKind.Panel, mapOf("widgetId" to widgetId, "title" to "Panel"))
        grace[key] = System.currentTimeMillis()
        tree = when {
            tree.hasKey(key) -> tree.removeKey(pickerKey)
            leaf != null -> tree.assign(leaf.id, key)
            else -> tree.addKey(key)
        }
        save(); focused = key; reveal = key
    }

    /** Every pane by key, as the frame draws it. */
    fun panes(): Map<String, PaneView> = buildMap {
        for (p in serverPanes) put("t:" + p.id, PaneView.ofPane(p))
        for (c in widgetCells) put(c.key, PaneView.ofCell(c))
        for (c in cells) put(c.key, PaneView.ofCell(c))
        for (p in pending) put(p.key, PaneView.ofPending(p))
    }

    fun ui() = WorkbenchUi(project, tree, panes(), layout, focused, full, fontScales.toMap())

    /** Follow the live state: the project's panes in their order, then launchers, then panels. */
    fun sync(state: ServerState?) {
        if (state != null) { loaded = true; lastState = state }
        if (project == null || state == null) return
        serverPanes = state.terminals.filter { it.project.equals(project, true) }.sortedBy { it.order }
        val now = System.currentTimeMillis()
        grace.entries.removeAll { now - it.value > 20_000 || serverPanes.any { p -> "t:" + p.id == it.key } }
        grace.entries.removeAll { e -> widgetCells.any { it.key == e.key } && e.key.startsWith("w:widget-") }
        val keys = serverPanes.map { "t:" + it.id } + grace.keys + pending.map { it.key } + cells.map { it.key } + widgetCells.map { it.key }
        val next = tree.sync(keys)
        if (next != tree) { tree = next; save() }
        if (fontScales.isEmpty()) for (k in keys) store.fontScale(k).takeIf { it != 1f }?.let { fontScales[k] = it }
    }

    /** Add a panel (the "+" menu, or a slot's launcher into that slot). Kinds that exist once just come into view. */
    fun add(kind: PaneKind, leafId: String? = null) {
        if (project == null) return
        val key: String
        if (kind == PaneKind.Terminal) {
            val p = PendingCell(Mosaic.newId())
            pending = pending + p
            key = p.key
        } else {
            val have = if (kind.unique) cells.firstOrNull { it.kind == kind } else null
            if (have != null) { reveal = have.key; focused = have.key; return }
            val c = WbCell(Mosaic.newId(), kind)
            cells = cells + c
            key = c.key
        }
        tree = if (leafId != null) tree.assign(leafId, key) else tree.addKey(key)
        save()
        focused = key
        reveal = key
    }

    /** Share the width out again: every pane its own column, in order (the add menu's Fit). */
    fun fit() {
        tree = Mosaic.default(tree.keys())
        save()
    }

    fun toggleLayout() {
        layout = if (layout == WbLayout.Columns) WbLayout.Stack else WbLayout.Columns
        store.layout = layout
    }

    // ─── Runs on: a new chat on this server, or on one of the owner's PCs ───

    /**
     * The PCs a new chat may run on now (POST /api/workers chat-places: online,
     * chats allowed, claude there). Empty hides the launcher's "Runs on"
     * choice: none can take a chat, a collaborator, or an older server.
     */
    var chatPlaces by mutableStateOf<List<mv.obitech.crundi.api.model.ChatPlace>>(emptyList()); private set
    private var placesAt = 0L
    private var placesLoading = false
    /** Each launcher's pick: "" this server, else "worker:<id>". */
    val chatWhere = mutableStateMapOf<String, String>()

    /** Ask for the PCs again, at most every 30 s unless [force] (a PC came, went or changed its switches). */
    fun loadChatPlaces(force: Boolean = false) {
        val a = api ?: return
        if (placesLoading || (!force && System.currentTimeMillis() - placesAt < 30_000)) return
        placesLoading = true
        scope.launch {
            val got = try { a.workers.chatPlaces() } catch (e: Exception) { chatPlaces }
            chatPlaces = got
            // A PC that went away is no longer a pick.
            for ((k, w) in chatWhere.toMap()) if (w.isNotEmpty() && got.none { it.where == w }) chatWhere.remove(k)
            placesAt = System.currentTimeMillis()
            placesLoading = false
        }
    }

    /** While a launcher shows: the list now, and again whenever the workers change. */
    suspend fun watchChatPlaces() {
        val a = api ?: return
        loadChatPlaces()
        runCatching { a.workerChanges().collect { loadChatPlaces(force = true) } }
    }

    /** The launcher's "Runs on" pick: "" for this server. */
    fun chooseWhere(pendingKey: String, where: String) {
        if (where.isEmpty()) chatWhere.remove(pendingKey) else chatWhere[pendingKey] = where
    }

    /** What a launcher's chat is sent with: a PC still on offer, else null (this server). */
    fun whereFor(pendingKey: String): String? = chatWhere[pendingKey]?.takeIf { w -> w.isNotEmpty() && chatPlaces.any { it.where == w } }

    /** A Claude launch asking which conversation (the route shows the dialog). */
    var chooser by mutableStateOf<SessionChooser?>(null); private set

    /**
     * A launcher's button. An empty shell starts at once; every Claude mode
     * asks which conversation first (the web's openSessionChooser): the list
     * loads while the launcher shows busy; with nothing earlier to pick it
     * starts a new one without asking; if the list fails, the dialog still
     * offers New session and says why.
     */
    fun pick(pendingKey: String, mode: LaunchMode) {
        if (mode == LaunchMode.Shell) { launch(pendingKey, mode); return }
        val p = project ?: return
        val a = api ?: return
        // A second tap while the list loads or the dialog is up (the web's crOpening / launchInFlight).
        if (launching[pendingKey] == true || chooser != null) return
        launching[pendingKey] = true
        launchErrors.remove(pendingKey)
        scope.launch {
            var list = emptyList<mv.obitech.crundi.api.model.ResumableSession>()
            var failed: String? = null
            try { list = a.chats.resumable(p) } catch (e: Exception) { failed = errorText(e) }
            launching.remove(pendingKey)
            if (failed == null && list.isEmpty()) launch(pendingKey, mode, "new", null)
            else chooser = SessionChooser(pendingKey, mode, list, failed)
        }
    }

    /** The chooser's New session. */
    fun chooseNew() { val c = chooser ?: return; chooser = null; launch(c.pendingKey, c.mode, "new", null) }

    /** A conversation picked: a heavy one in UI Mode asks how first; a terminal resumes it directly (its CLI asks its own question). */
    fun choosePick(s: mv.obitech.crundi.api.model.ResumableSession) {
        val c = chooser ?: return
        if (c.mode.isChat && s.heavy) { chooser = c.copy(heavy = s); return }
        chooser = null
        launch(c.pendingKey, c.mode, "resume", s.id)
    }

    /** The heavy choice: [how] compact or resume, of the conversation that was picked. */
    fun chooseResume(s: mv.obitech.crundi.api.model.ResumableSession, how: String) {
        val c = chooser ?: return
        chooser = null
        launch(c.pendingKey, c.mode, if (how == "compact") "compact" else "resume", s.id)
    }

    /** Back to the list from the heavy choice. */
    fun chooserBack() { chooser = chooser?.copy(heavy = null, failed = null) }

    /** Cancel: nothing launches. */
    fun cancelChooser() { chooser = null }

    /**
     * Start what a launcher was asked for, and put the new pane where the
     * launcher was. [sessionMode] new, resume or compact, with [resumeId] the
     * conversation, as the web's launchTerminal.
     */
    fun launch(pendingKey: String, mode: LaunchMode, sessionMode: String? = null, resumeId: String? = null) {
        val p = project ?: return
        val a = api ?: return
        launching[pendingKey] = true
        launchErrors.remove(pendingKey)
        scope.launch {
            try {
                val created = when (mode) {
                    LaunchMode.Chat, LaunchMode.ChatSkip -> a.chats.create(chatLaunch(p, mode, sessionMode, resumeId).copy(where = whereFor(pendingKey)))
                    LaunchMode.Shell -> a.terminals.create(p, shell = true, where = whereFor(pendingKey))
                    // A shell runs no Claude, so only Claude terminals carry a conversation.
                    LaunchMode.Terminal, LaunchMode.TerminalSkip -> a.terminals.create(
                        p, skipPermissions = (mode == LaunchMode.TerminalSkip).takeIf { it },
                        sessionMode = sessionMode, resumeId = if (sessionMode != null) resumeId.orEmpty() else null,
                        where = whereFor(pendingKey),
                    )
                }
                val newKey = "t:" + created.id
                grace[newKey] = System.currentTimeMillis()
                pending = pending.filter { it.key != pendingKey }
                chatWhere.remove(pendingKey)
                tree = tree.leafOf(pendingKey)?.let { l -> tree.assign(l.id, newKey) } ?: tree.addKey(newKey)
                save()
                focused = newKey
            } catch (e: Exception) {
                launchErrors[pendingKey] = errorText(e)
            } finally {
                launching.remove(pendingKey)
            }
        }
    }

    private fun act(what: String, block: suspend () -> Unit) {
        scope.launch { try { block() } catch (e: Exception) { notice = "$what: " + errorText(e) } }
    }

    // ─── PaneActions ───

    override fun focus(v: PaneView) { focused = v.key }

    override fun full(v: PaneView, on: Boolean) { full = if (on) v.key else null; if (on) focused = v.key }

    override fun rename(v: PaneView) { renaming = v }

    /** A rename by the person: theirs from then on. Not sent when nothing was changed (TitleBy.toSend). */
    fun applyRename(v: PaneView, title: String) {
        val id = v.paneId ?: return
        val t = mv.obitech.crundi.ui.chats.TitleBy.toSend(v.title, title) ?: return
        act("Rename failed") { if (v.kind == PaneKind.Chat) api?.chats?.rename(id, t) else api?.terminals?.rename(id, t) }
    }

    /** "Let Claude name it": the person gives the pane's title back. */
    fun letClaudeName(v: PaneView) {
        val id = v.paneId ?: return
        val chat = v.kind == PaneKind.Chat
        act("Could not give the title back to Claude") {
            val a = if (chat) api?.chats?.autoTitle(id) else api?.terminals?.autoTitle(id)
            if (a != null) notice = mv.obitech.crundi.ui.chats.TitleBy.words(a, chat)
        }
    }

    /**
     * Change what a panel cell shows, kept with the cell (notes: pageId and
     * title; factory: runId and title). A null value removes that key.
     */
    fun setCellData(key: String, vararg changes: Pair<String, String?>) {
        val cell = cells.firstOrNull { it.key == key } ?: return
        if (changes.all { (k, value) -> cell.data[k] == value }) return
        cells = cells.map { c ->
            if (c.key != key) c else {
                val d = c.data.toMutableMap()
                for ((k, value) in changes) if (value == null) d.remove(k) else d[k] = value
                c.copy(data = d)
            }
        }
        save()
    }

    override fun close(v: PaneView) {
        when (v.kind) {
            PaneKind.Chat -> act("Could not close the chat") { api?.chats?.close(v.paneId!!) }
            PaneKind.Terminal -> act("Could not close the terminal") { api?.terminals?.close(v.paneId!!) }
            PaneKind.Parked -> act("Could not close it") { api?.terminals?.discard(v.paneId!!) }
            PaneKind.Pending -> { pending = pending.filter { it.key != v.key }; chatWhere.remove(v.key); tree = tree.removeKey(v.key); save() }
            else -> {
                // A server panel's pane: closing it closes the panel (it stays in the Panels tab).
                v.cell?.data?.get("widgetId")?.takeIf { v.key.startsWith("w:widget-") }?.let { wid ->
                    widgetCells = widgetCells.filter { it.key != v.key }
                    act("Could not close the panel") { api?.widgets?.update(project ?: "", wid, closed = true) }
                }
                cells = cells.filter { it.key != v.key }; tree = tree.removeKey(v.key); save()
            }
        }
        if (full == v.key) full = null
    }

    override fun font(v: PaneView, delta: Int) {
        val now = fontScales[v.key] ?: 1f
        val next = if (delta == 0) 1f else (now + 0.1f * delta).coerceIn(0.7f, 1.6f)
        if (next == 1f) fontScales.remove(v.key) else fontScales[v.key] = next
        store.setFontScale(v.key, next)
    }

    override fun bubble(v: PaneView) { v.paneId?.let { host.openBubble(it) } }

    override fun split(v: PaneView, dir: Mosaic.Dir) {
        val l = tree.leafOf(v.key) ?: return
        tree = tree.splitLeaf(l.id, dir); save()
    }

    override fun move(v: PaneView, by: Int) { tree = tree.moveColumn(v.key, by); save(); reveal = v.key }

    override fun refresh(v: PaneView) { refreshes[v.key] = (refreshes[v.key] ?: 0) + 1 }

    override fun resume(v: PaneView, mode: String) {
        val id = v.paneId ?: return
        resuming[v.key] = true
        resumingMode[v.key] = mode
        scope.launch {
            try {
                val newId = api?.terminals?.resume(id, mode) ?: return@launch
                val newKey = "t:$newId"
                if (newKey != v.key) {
                    grace[newKey] = System.currentTimeMillis()
                    tree = tree.leafOf(v.key)?.let { l -> tree.assign(l.id, newKey) } ?: tree
                    save()
                }
            } catch (e: Exception) {
                notice = "Could not resume it: " + errorText(e)
            } finally { resuming.remove(v.key); resumingMode.remove(v.key) }
        }
    }

    // ─── WorkbenchActions ───

    override fun launch(slotLeafId: String, kind: PaneKind) = add(kind, slotLeafId)

    override fun splitSlot(leafId: String, dir: Mosaic.Dir) { tree = tree.splitLeaf(leafId, dir); save() }

    override fun removeSlot(leafId: String) { tree = tree.collapse(leafId); save() }

    override fun resize(splitId: String, sizes: List<Float>) { tree = tree.resize(splitId, sizes); save() }
}

val LocalWorkbench = compositionLocalOf<WorkbenchController?> { null }

/** The workbench of the current project, kept in step with the live state. */
@Composable
fun rememberWorkbench(api: CrundiClient?, project: String?, store: WorkbenchStore, host: Host): WorkbenchController {
    val scope = rememberCoroutineScope()
    val wb = remember(api, project, store) { WorkbenchController(project, store, api, scope, host) }
    if (api != null) LaunchedEffect(wb) { api.events.state.collect { wb.sync(it) } }
    // The project's panels, for the ones placed in the workbench; again on every panel change.
    if (api != null && project != null) LaunchedEffect(wb) {
        val p = project
        suspend fun load() { runCatching { api.widgets.list(p) }.onSuccess { wb.setWidgets(it) } }
        load()
        api.events.changes("widget").collect { ev -> if (ev.data.str("kind") !in setOf("data", "store", "render")) load() }
    }
    return wb
}
