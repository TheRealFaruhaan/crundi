package mv.obitech.crundi.ui.workbench

import mv.obitech.crundi.api.model.listedIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.model.ChatPlace
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ResumableSession
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.ui.chats.ChatPlanBus
import mv.obitech.crundi.ui.chats.TitleBy
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.panels.WidgetListStore
import mv.obitech.crundi.ui.panels.placeOf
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
    /** The folder on show: a project's alias, or an open worktree's (its own workbench and layout, next-4.md E). */
    val project: String?,
    private val store: WorkbenchStore,
    private val api: CrundiClient?,
    private val scope: CoroutineScope,
    private val host: Host,
    /** The project [project] belongs to (itself unless a worktree is open): its widgets, and its worktrees' chats listed. */
    val home: String? = project,
) : WorkbenchActions {
    var tree by mutableStateOf(project?.let { store.tree(it) } ?: Mosaic.leaf(null)); private set
    var cells by mutableStateOf(project?.let { store.cells(it) }.orEmpty()); private set
    var pending by mutableStateOf(project?.let { store.pending(it) }.orEmpty()); private set
    @set:JvmName("putLayout") var layout by mutableStateOf(store.layout); private set
    /** The Claude mode this project launched last, marked in the launcher with a dot (the web's .tl-last). */
    var lastMode by mutableStateOf(project?.let { store.lastMode(it) }); private set
    /** The first pane state has arrived: until then the route shows loading (or why it is not coming), not an empty launcher. */
    var loaded by mutableStateOf(false); private set
    private var inUse by mutableStateOf(project?.let { store.shown(it) })
    /**
     * The pane in use (the one shown on the phone), kept per project: after a restart of the app, or a switch of
     * project and back, the workbench opens on it. Whatever is asked for since (a jump, a widget) wins.
     */
    var focused: String?
        get() = inUse
        private set(v) { restoring = null; if (v != inUse) { inUse = v; project?.let { store.setShown(it, v) } } }
    /** The kept pane while the workbench has not listed it yet (a widget's comes after the first state). */
    private var restoring: String? = inUse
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
    /** Why a pane's resume failed, in the server's words: the parked card's alert line (build spec 4, 1.2). */
    val resumeErrors = mutableStateMapOf<String, String>()
    /** Bumped to reload a panel (the header's Refresh). */
    val refreshes = mutableStateMapOf<String, Int>()
    /** A chat or terminal on a PC whose "Bring changes back" sheet is open (the route shows it). */
    var pulling by mutableStateOf<PaneView?>(null)

    // State, so a pane changing on the server (put to sleep, resumed) redraws the
    // workbench by itself; as a plain field it showed only after something else
    // changed, e.g. pressing Resume a second time.
    private var serverPanes by mutableStateOf<List<Pane>>(emptyList())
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
    /** Signed in as a collaborator (the live state's role): no Factory or Notes panel is offered or kept. */
    var collaborator by mutableStateOf(false)
        private set

    fun setWidgets(list: List<Widget>) {
        val fresh = list.filter { placeOf(it) == "cell" }.map { widgetCell(it.id, it.title) }
        // A widget's pane opened here is the list's once a list has it; until then (a list asked for before the
        // move, coming back after it) the pane stays, for its grace.
        grace.keys.removeAll { k -> k.startsWith("w:widget-") && fresh.any { it.key == k } }
        widgetCells = fresh + widgetCells.filter { c -> c.key in grace && fresh.none { it.key == c.key } }
        sync(lastState)
        // Everything is listed: a kept pane that is not there is gone, and one that comes later does not take over.
        if (lastState != null) restoring = null
    }

    /**
     * A Panel pane's chooser picked [widgetId]: the chooser hands its place in
     * the layout to that panel's own pane, as the web's applyWidgetPickSwaps.
     */
    fun swapPicker(pickerKey: String, widgetId: String, title: String = "") {
        val key = "w:widget-$widgetId"
        val leaf = tree.leafOf(pickerKey)
        cells = cells.filter { it.key != pickerKey }
        if (!widgetCells.any { it.key == key }) widgetCells = widgetCells + widgetCell(widgetId, title)
        grace[key] = System.currentTimeMillis()
        tree = when {
            tree.hasKey(key) -> tree.removeKey(pickerKey)
            leaf != null -> tree.assign(leaf.id, key)
            else -> tree.addKey(key)
        }
        save(); focused = key; reveal = key
    }

    /**
     * A widget moved to a pane from outside the workbench (the inline card's Open as a pane, build spec 6, 3.6):
     * its own pane, added to the layout when it is not there yet, beside its chat ([besideChat]'s pane split to the
     * right, as the web's widgetBesideWish) or else in the first empty place; it comes into view and takes the focus.
     */
    fun openWidget(widgetId: String, title: String, besideChat: String? = null) {
        val key = "w:widget-$widgetId"
        if (!widgetCells.any { it.key == key }) widgetCells = widgetCells + widgetCell(widgetId, title)
        grace[key] = System.currentTimeMillis()
        if (!tree.hasKey(key)) tree = tree.placeBeside(key, besideChat?.let { "t:$it" })
        save(); focused = key; reveal = key
    }

    /** The inline card's Go to pane: the widget's pane, already in the layout, comes into view and takes the focus. */
    fun goToWidget(widgetId: String) {
        val key = "w:widget-$widgetId"
        if (!tree.hasKey(key)) return
        focused = key; reveal = key
    }

    private fun widgetCell(id: String, title: String) = WbCell("widget-$id", PaneKind.Panel, mapOf("widgetId" to id, "title" to title.ifEmpty { "Widget" }))

    /** Every pane by key, as the frame draws it. */
    fun panes(): Map<String, PaneView> = buildMap {
        for (p in serverPanes) put("t:" + p.id, PaneView.ofPane(p, project))
        for (c in widgetCells) put(c.key, PaneView.ofCell(c))
        for (c in cells) put(c.key, PaneView.ofCell(c))
        for (p in pending) put(p.key, PaneView.ofPending(p))
    }

    fun ui() = WorkbenchUi(project, tree, panes(), layout, focused, full, fontScales.toMap(), collaborator)

    /** Follow the live state: the project's panes in their order, then launchers, then panels. */
    fun sync(state: ServerState?) {
        val first = !loaded
        if (state != null) { loaded = true; lastState = state; collaborator = state.role == "collaborator" }
        if (project == null || state == null) return
        // A Factory or Notes panel kept from the owner's visit is not a collaborator's (the web's wbHidden): it goes.
        if (collaborator && cells.any { it.kind in PaneKind.collabHidden }) cells = cells.filter { it.kind !in PaneKind.collabHidden }
        // Its own chats and terminals, and in a project its worktrees' chats too (not their terminals), the branch beside them.
        serverPanes = state.terminals.filter { listedIn(it, project, home ?: project, it.isChat) }.sortedBy { it.order }
        val now = System.currentTimeMillis()
        grace.entries.removeAll { now - it.value > 20_000 || serverPanes.any { p -> "t:" + p.id == it.key } }
        val keys = serverPanes.map { "t:" + it.id } + grace.keys + pending.map { it.key } + cells.map { it.key } + widgetCells.map { it.key }
        // A widget opened as a pane from another project's chat goes beside that chat when its pane first appears.
        var placed = tree
        // A wish for a pane already in the layout is spent too: it never moves a pane the person placed later.
        for (k in keys) WidgetPaneWish.take(k)?.let { chat -> if (!placed.hasKey(k)) { placed = placed.placeBeside(k, "t:$chat"); focused = k; reveal = k } }
        val next = placed.sync(keys)
        if (next != tree) { tree = next; save() }
        // The kept pane: the first time the workbench opens on it (WorkbenchRoute); one listed later is brought in.
        restoring?.takeIf { tree.stripColumn(it) >= 0 }?.let { k -> restoring = null; if (!first && reveal == null) reveal = k }
        if (fontScales.isEmpty()) for (k in keys) store.fontScale(k).takeIf { it != 1f }?.let { fontScales[k] = it }
    }

    /** Add a panel (the "+" menu, or a slot's launcher into that slot). Kinds that exist once just come into view. */
    fun add(kind: PaneKind, leafId: String? = null) {
        if (project == null || (collaborator && kind in PaneKind.collabHidden)) return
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

    /** A worktree's menu (next-4.md E): New chat, New terminal: a launcher panel, pressed at once with [mode]. */
    /** A new pane of [mode]; with [ask] false (a worktree's New chat, F35) nothing asks: a new chat, a new terminal. */
    fun startNew(mode: LaunchMode, ask: Boolean = true) {
        if (project == null || (collaborator && mode != LaunchMode.Chat)) return
        val p = PendingCell(Mosaic.newId())
        pending = pending + p
        tree = tree.addKey(p.key)
        save()
        focused = p.key
        reveal = p.key
        if (ask) pick(p.key, mode) else if (mode == LaunchMode.Shell) launch(p.key, mode) else launch(p.key, mode, "new", null)
    }

    /** The "+" menu's and the Workbench sheet's Add a panel. */
    override fun addPanel(kind: PaneKind) = add(kind)

    /**
     * Share the width out again (the + menu's and the Workbench sheet's, the
     * web's mosaicFitToScreen): every split back to even parts. The layout
     * keeps its shape and a pinned pane keeps its size.
     */
    override fun fit() {
        tree = tree.evenOut()
        save()
    }

    /** A layout preset (Q9b): the panes in layout order into its slots, pins kept, as the web's mosaicApplyPreset. */
    override fun preset(p: WbPreset) {
        if (project == null) return
        tree = presetTree(p, tree.keys(), tree.pins())
        save()
        focused?.let { reveal = it }
    }

    /** One at a time (Columns) or All stacked (Stack), the phone's choice, kept for every project. */
    override fun setLayout(l: WbLayout) {
        layout = l
        store.layout = l
    }

    fun toggleLayout() = setLayout(if (layout == WbLayout.Columns) WbLayout.Stack else WbLayout.Columns)

    /** Is this pane pinned? */
    fun pinned(key: String): Boolean = tree.leafOf(key)?.pin != null

    // ─── Runs on: a new chat on this server, or on one of the owner's PCs ───

    /**
     * The PCs a new chat may run on now (POST /api/workers chat-places: online,
     * chats allowed, claude there). Empty hides the launcher's "Runs on"
     * choice: none can take a chat, a collaborator, or an older server.
     */
    var chatPlaces by mutableStateOf<List<ChatPlace>>(emptyList()); private set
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
     * loads while the launcher shows busy (the dialog opens on "Loading earlier conversations" if it takes
     * longer than 250 ms); with nothing earlier to pick it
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
            // Shown at once only when the list is slow to come (250 ms): then the rows' place says it is loading.
            var shown = false
            val slow = launch {
                delay(CHOOSER_SLOW_MS)
                shown = true
                chooser = SessionChooser(pendingKey, mode, emptyList(), loading = true)
            }
            var list = emptyList<ResumableSession>()
            var failed: String? = null
            try { list = a.chats.resumable(p) } catch (e: CancellationException) { throw e } catch (e: Exception) { failed = errorText(e) }
            slow.cancel()
            launching.remove(pendingKey)
            // Closed while it loaded: nothing more to do.
            if (shown && chooser?.pendingKey != pendingKey) return@launch
            // Nothing earlier to pick: the dialog would hold a single row.
            if (failed == null && list.isEmpty()) { chooser = null; launch(pendingKey, mode, "new", null) }
            else chooser = SessionChooser(pendingKey, mode, list, failed)
        }
    }

    /** The chooser's New session. */
    fun chooseNew() { val c = chooser ?: return; chooser = null; launch(c.pendingKey, c.mode, "new", null) }

    /** A conversation picked: a heavy one in UI Mode asks how first; a terminal resumes it directly (its CLI asks its own question). */
    fun choosePick(s: ResumableSession) {
        val c = chooser ?: return
        if (c.mode.isChat && s.heavy) { chooser = c.copy(heavy = s); return }
        chooser = null
        launch(c.pendingKey, c.mode, "resume", s.id)
    }

    /** The heavy choice: [how] compact or resume, of the conversation that was picked. */
    fun chooseResume(s: ResumableSession, how: String) {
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
        // The launcher marks it next time (the web's rememberLaunchMode, at the launch).
        if (mode != LaunchMode.Shell) { store.setLastMode(p, mode); lastMode = mode }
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
        val t = TitleBy.toSend(v.title, title) ?: return
        act("Rename failed") { if (v.kind == PaneKind.Chat) api?.chats?.rename(id, t) else api?.terminals?.rename(id, t) }
    }

    /** "Let Claude name it": the person gives the pane's title back. */
    override fun letClaudeName(v: PaneView) {
        val id = v.paneId ?: return
        val chat = v.kind == PaneKind.Chat
        act("Could not give the title back to Claude") {
            val a = if (chat) api?.chats?.autoTitle(id) else api?.terminals?.autoTitle(id)
            if (a != null) notice = TitleBy.words(a, chat)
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
                // A widget's pane: closing it closes the widget (it stays in the Widgets tab).
                v.cell?.data?.get("widgetId")?.takeIf { v.key.startsWith("w:widget-") }?.let { wid ->
                    widgetCells = widgetCells.filter { it.key != v.key }
                    act("Could not close the widget") { api?.widgets?.update(project ?: "", wid, closed = true) }
                }
                cells = cells.filter { it.key != v.key }; tree = tree.removeKey(v.key); save()
            }
        }
        if (full == v.key) full = null
    }

    override fun font(v: PaneView, delta: Int) {
        // In whole px from the web's 13 base, as the web's A− and A+ step it: 13 px is a scale of 1.
        val now = fontScales[v.key] ?: 1f
        val px = Math.round(now * PaneTextPx.BASE)
        val next = if (delta == 0) 1f else (px + delta).coerceIn(PaneTextPx.MIN, PaneTextPx.MAX) / PaneTextPx.BASE.toFloat()
        if (next == 1f) fontScales.remove(v.key) else fontScales[v.key] = next
        store.setFontScale(v.key, next)
    }

    override fun bubble(v: PaneView) { v.paneId?.let { host.openBubble(it) } }

    override fun split(v: PaneView, dir: Mosaic.Dir) {
        val l = tree.leafOf(v.key) ?: return
        tree = tree.splitLeaf(l.id, dir); save()
    }

    /** A move needs a column on that side: an edge pane, or one alone, has none (its row says why). */
    override fun canMove(v: PaneView, by: Int): Boolean {
        val i = tree.columnOf(v.key)
        return i >= 0 && (i + by) in tree.columns().indices
    }

    override fun move(v: PaneView, by: Int) {
        // A pinned pane stays where it is, and so does what is next to it (the web's shlPaneMove).
        val cols = tree.columns()
        val i = tree.columnOf(v.key)
        val j = i + by
        if (i >= 0 && j in cols.indices && (cols[i].hasPin() || cols[j].hasPin())) { notice = PINNED_STAYS; return }
        tree = tree.moveColumn(v.key, by); save(); reveal = v.key
    }

    /**
     * Pin size and position, or unpin. [size] is the pane's size now on a
     * tablet; on the phone it is null and the pin only keeps the pane's place.
     */
    override fun pin(v: PaneView, size: Pin?) {
        val l = tree.leafOf(v.key) ?: return
        tree = tree.setPin(l.id, if (l.pin != null) null else (size ?: Pin()))
        save()
    }

    /** Drag to reorder: the pane trades places with the one at [onto]. Pinned panes stay where they are. */
    override fun dropOn(v: PaneView, onto: String) {
        // Onto an empty slot: the pane moves there and its old place closes up (mosaicAssignToLeaf).
        if (onto.startsWith(SLOT_DROP)) {
            val from = tree.leafOf(v.key) ?: return
            if (from.pin != null) { notice = PINNED_STAYS; return }
            tree = tree.assign(onto.removePrefix(SLOT_DROP), v.key); save(); focused = v.key
            return
        }
        val from = tree.leafOf(v.key) ?: return
        val to = tree.leafOf(onto) ?: return
        if (from.id == to.id) return
        if (from.pin != null || to.pin != null) { notice = PINNED_STAYS; return }
        tree = tree.assign(to.id, v.key); save(); focused = v.key
    }

    /** The phone strip's drag (Issue 5d): [key]'s pane takes [onto]'s place in layout order, kept with the layout. */
    override fun reorder(key: String, onto: String) {
        fun leafId(k: String) = if (k.startsWith(SLOT_DROP)) k.removePrefix(SLOT_DROP) else tree.leafOf(k)?.id
        val from = leafId(key) ?: return
        val to = leafId(onto) ?: return
        if (from == to) return
        val leaves = tree.leaves()
        if (leaves.any { (it.id == from || it.id == to) && it.pin != null }) { notice = PINNED_STAYS; return }
        val next = tree.moveInOrder(from, to)
        if (next == tree) return
        tree = next; save()
        if (!key.startsWith(SLOT_DROP)) focused = key
    }

    /** A Notes pane back to its list of pages (the header's Pages). */
    override fun pages(v: PaneView) { setCellData(v.key, "pageId" to null, "title" to null) }

    /** "Bring changes back" from the PC a chat or terminal runs on: the route opens its sheet. */
    override fun bringBack(v: PaneView) { if (v.pane?.runsOn != null) pulling = v }

    /**
     * The plan pill and "Show the plan" (the web's chat-plan): the chat comes
     * into view and into use, and the chat in that pane opens its Plan sheet,
     * the same the bubble's menu opens (ChatPlanBus).
     */
    override fun plan(v: PaneView) {
        focused = v.key
        reveal = v.key
        if (v.kind == PaneKind.Chat) v.paneId?.let { ChatPlanBus.open(it) }
    }

    override fun refresh(v: PaneView) { refreshes[v.key] = (refreshes[v.key] ?: 0) + 1 }

    override fun resume(v: PaneView, mode: String) {
        if (v.paneId == null || resuming[v.key] == true) return
        resuming[v.key] = true
        resumingMode[v.key] = mode
        resumeErrors.remove(v.key)
        scope.launch {
            try {
                resumeNow(v, mode)
            } catch (e: CancellationException) { throw e } catch (e: Exception) {
                resumeErrors[v.key] = "Could not resume it: " + errorText(e)
            } finally { resuming.remove(v.key); resumingMode.remove(v.key) }
        }
    }

    /**
     * Bring the parked pane [v] back ([mode] resume, compact, new) and answer the id it came back under. When
     * that is another id (its own was taken), the slot is handed to the new pane, so it comes back in place.
     * Throws what the server said. A chat in a pane resumes through this too (LocalPaneResume).
     */
    suspend fun resumeNow(v: PaneView, mode: String, carry: PaneCarry? = null): String {
        val id = v.paneId ?: error("No pane to resume")
        val a = api ?: error("Not connected")
        val newId = a.terminals.resume(id, mode).ifEmpty { id }
        val newKey = "t:$newId"
        if (newKey != v.key) {
            // The screen that asked goes with the old key: what it still had to do waits for the new one (known f).
            if (carry != null) carries[newId] = carry
            grace[newKey] = System.currentTimeMillis()
            tree = tree.leafOf(v.key)?.let { l -> tree.assign(l.id, newKey) } ?: tree
            save()
        }
        return newId
    }

    // What a chat resumed under another id still owes it, by the new id; taken once by its screen. Never drawn.
    private val carries = mutableMapOf<String, PaneCarry>()

    /** The [PaneCarry] left for the chat [id], once. */
    fun takeCarry(id: String): PaneCarry? = carries.remove(id)

    // ─── WorkbenchActions ───

    override fun launch(slotLeafId: String, kind: PaneKind) = add(kind, slotLeafId)

    override fun showSlot(key: String) { focused = key }

    override fun splitSlot(leafId: String, dir: Mosaic.Dir) { tree = tree.splitLeaf(leafId, dir); save() }

    override fun removeSlot(leafId: String) { tree = tree.collapse(leafId); save() }

    override fun resize(splitId: String, sizes: List<Float>) { tree = tree.resize(splitId, sizes); save() }
}

/** What a refused move or drag says. */
private const val PINNED_STAYS = "A pinned pane stays where it is. Unpin it to move it."

val LocalWorkbench = compositionLocalOf<WorkbenchController?> { null }

/** The workbench of the current project, kept in step with the live state. */
@Composable
fun rememberWorkbench(api: CrundiClient?, project: String?, store: WorkbenchStore, host: Host, lists: WidgetListStore? = null, home: String? = project): WorkbenchController {
    val scope = rememberCoroutineScope()
    val wb = remember(api, project, home, store) { WorkbenchController(project, store, api, scope, host, home) }
    if (api != null) LaunchedEffect(wb) { api.events.state.collect { wb.sync(it) } }
    // The project's widgets, for the ones placed in the workbench: the shared list (one GET per change for every
    // reader), each time it comes back.
    if (api != null && project != null) {
        val shared = lists ?: remember(api) { WidgetListStore(api, scope) }
        // Widgets belong to the project, also in a worktree.
        val owner = home ?: project
        val entry = remember(shared, owner) { shared.entry(owner) }
        DisposableEffect(shared, entry) {
            shared.acquire(entry)
            onDispose { shared.release(entry) }
        }
        LaunchedEffect(wb, entry) { snapshotFlow { entry.state.value }.collect { l -> if (l is Load.Ready) wb.setWidgets(l.value) } }
    }
    return wb
}

/** A pane's text size in px, as the web's: 13 by default, 9 to 21 (a scale of 0.7 to 1.6 over the phone's font, as before). */
object PaneTextPx {
    const val BASE = 13
    const val MIN = 9
    const val MAX = 21
}

/**
 * A widget asked to open as a pane beside its chat in a workbench not on screen yet (an inline card of another
 * project's chat): that project's workbench places it there when the widget's pane first appears (the web's
 * widgetBesideWish).
 */
object WidgetPaneWish {
    private val wishes = HashMap<String, String>()
    @Synchronized fun beside(widgetId: String, chatId: String) { wishes["w:widget-$widgetId"] = chatId }
    @Synchronized fun take(key: String): String? = wishes.remove(key)
}
