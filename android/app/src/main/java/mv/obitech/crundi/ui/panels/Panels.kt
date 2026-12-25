package mv.obitech.crundi.ui.panels

import android.content.Context
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.api.model.WidgetVersion
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsFoot
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCard
import mv.obitech.crundi.ui.ds.DsChipData
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.ds.DsRow
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSeparator
import mv.obitech.crundi.ui.ds.DsSubmenuChevron
import mv.obitech.crundi.ui.ds.DsStrip
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.operations.NotLoaded
import mv.obitech.crundi.ui.workspace.media.MdDimens
import mv.obitech.crundi.ui.workspace.media.PictureViewer
import mv.obitech.crundi.ui.operations.Actions
import mv.obitech.crundi.ui.operations.Fmt
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.rememberActions
import mv.obitech.crundi.ui.operations.rememberLoad
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.LocalWorkbench
import mv.obitech.crundi.ui.workbench.WbCell

/*
 * Owned by ui.operations. Widgets (build spec 6; the Kotlin names keep "Panel", D15): the Widgets tab, a widget's
 * pane in the workbench and its picker, a chat's dock, the inline card in the transcript and the top bar's chip
 * popover, in the frames of WidgetFrames.kt. The widget's own document is PanelFrame (the WebView exception, see
 * PanelFrame.kt); everything around it is native, on the design system.
 */

// ─────────────────────────── The Widgets tab ───────────────────────────

/** What the selected widget's stage shows: the widget, Claude's check renders, or its versions. */
enum class PanelPane { Panel, Checks, History }

data class PanelsState(
    val project: String,
    val list: Load<List<Widget>>,
    val selected: String? = null,
    val pane: PanelPane = PanelPane.Panel,
    val versions: Load<List<WidgetVersion>> = Load.Loading,
    val shots: Load<List<PanelShot>> = Load.Loading,
    val shotsAt: Long = 0,
    val reloadKey: Int = 0,
    val busy: String? = null,
    val note: Actions.Note? = null,
    val now: Long = System.currentTimeMillis(),
    /** The bar's "…" sheet (phone) or Move to menu open at the start: the screenshots. */
    val moreOpen: Boolean = false,
    val deleting: Boolean = false,
    /** Move to's places open at the start (with [moreOpen] on the phone: the sheet's next step). */
    val moving: Boolean = false,
    /** The widgets whose view in the tab could not be loaded or did not start: their rows say "error" (the web's). */
    val failed: Set<String> = emptySet(),
) {
    val widgets get() = list.valueOrNull.orEmpty()
    val ordered get() = tabOrder(widgets)
    val current get() = ordered.firstOrNull { it.id == selected } ?: ordered.firstOrNull()
}

class PanelsEvents(
    val onSelect: (String) -> Unit = {},
    val onPane: (PanelPane) -> Unit = {},
    val onSlot: (Widget, String) -> Unit = { _, _ -> },
    val onPin: (Widget) -> Unit = {},
    val onGlobal: (Widget, Boolean) -> Unit = { _, _ -> },
    val onReload: () -> Unit = {},
    val onClose: (Widget) -> Unit = {},
    val onReopen: (Widget) -> Unit = {},
    val onDelete: (Widget) -> Unit = {},
    val onRestore: (Widget, Int) -> Unit = { _, _ -> },
    val onRetry: () -> Unit = {},
    val onCloseNote: () -> Unit = {},
    val shotPath: (Widget, PanelShot) -> String? = { _, _ -> null },
    /** One check render saved to the phone (the viewer's Download); null: none. */
    val saveShot: ((Widget, PanelShot) -> Unit)? = null,
    /** Its view in the tab could not be loaded or did not start (true), or came up after all (false). */
    val onFail: (Widget, Boolean) -> Unit = { _, _ -> },
)

@Composable
fun PanelsRoute() {
    val api = LocalAppServices.current.api
    val ctx = LocalContext.current
    val toast = mv.obitech.crundi.ui.workspace.rememberToast()
    val scope = rememberCoroutineScope()
    val project = currentPanelProject()
    val list = rememberPanelList(project)
    val actions = rememberActions()
    var selected by remember(project) { mutableStateOf<String?>(null) }
    var pane by remember(project) { mutableStateOf(PanelPane.Panel) }
    var reloadKey by remember { mutableIntStateOf(0) }
    // The widgets whose view here could not be loaded or did not start, said on a change only.
    val failed = remember(project) { androidx.compose.runtime.mutableStateListOf<String>() }
    // "Open in the Widgets tab" from a frame's "…" (and Cru, and a /?widget= link): the tab at that widget, once,
    // in the project the ask names (a link from another project's chat).
    val asked by WidgetsTabBus.asked.collectAsStateWithLifecycle()
    val shell = LocalAppServices.current.shell
    val shellState by shell.state.collectAsStateWithLifecycle()
    val known = remember(shellState.projects) { shellState.projects.map { it.alias } }
    LaunchedEffect(asked, project, known) {
        val a = asked ?: return@LaunchedEffect
        when (val step = widgetAskStep(a.project, project, known, WidgetsTabBus.hasSwitched(a))) {
            AskStep.Wait -> return@LaunchedEffect
            is AskStep.Switch -> { WidgetsTabBus.switchedFor(a); shell.selectProject(step.alias); return@LaunchedEffect }
            // Shown here: at the widget when this project has it (the tab falls back to its first otherwise).
            AskStep.Here -> { selected = a.id; pane = PanelPane.Panel; WidgetsTabBus.taken(a) }
        }
    }
    val widgets = list.value.valueOrNull.orEmpty()
    val current = tabOrder(widgets).let { s -> s.firstOrNull { it.id == selected } ?: s.firstOrNull() }
    val versions = rememberLoad(api, project, current?.id, pane == PanelPane.History) {
        if (current != null && pane == PanelPane.History) api?.widgets?.versions(project, current.id).orEmpty() else emptyList()
    }
    val renders = rememberLoad(api, project, current?.id, pane == PanelPane.Checks) {
        if (current != null && pane == PanelPane.Checks) parseShots(api?.widgets?.renders(project, current.id)) else emptyList<PanelShot>() to 0L
    }
    PanelsScreen(
        PanelsState(
            project, list.value, current?.id, pane,
            versions.value,
            when (val r = renders.value) { is Load.Ready -> Load.Ready(r.value.first); is Load.Failed -> r; Load.Loading -> Load.Loading },
            renders.value.valueOrNull?.second ?: 0L,
            reloadKey, actions.busy, actions.note,
            failed = failed.toSet(),
        ),
        PanelsEvents(
            onSelect = { selected = it; pane = PanelPane.Panel },
            onPane = { pane = if (pane == it) PanelPane.Panel else it },
            onSlot = { w, s -> actions.run(w.id, movedWords(s), list::reload) { api!!.widgets.update(project, w.id, slot = s) } },
            onPin = { w -> actions.run(w.id, after = list::reload) { api!!.widgets.update(project, w.id, pinned = !w.kept) } },
            onGlobal = { w, on ->
                actions.run(w.id, after = list::reload) { val r = api!!.widgets.setGlobal(project, w.id, on); actions.note = Actions.Note(scopeWords(on, r.inPlace), false) }
            },
            onReload = { pane = PanelPane.Panel; reloadKey++ },
            onClose = { w -> actions.run(w.id, "Closed ${w.title}", list::reload) { api!!.widgets.update(project, w.id, closed = true) } },
            onReopen = { w -> actions.run(w.id, "Reopened ${w.title}", list::reload) { api!!.widgets.update(project, w.id, closed = false) } },
            onDelete = { w -> actions.run(w.id, "Deleted ${w.title}", { selected = null; list.reload() }) { api!!.widgets.delete(project, w.id) } },
            onRestore = { w, v -> actions.run(w.id, "Restored v$v", { pane = PanelPane.Panel; reloadKey++ }) { api!!.widgets.rollback(project, w.id, v) } },
            onRetry = list::reload,
            onCloseNote = actions::clear,
            shotPath = { w, s -> api?.widgets?.renderImagePath(project, w.id, s.name) },
            saveShot = api?.let { a -> { w, s -> saveShotFile(ctx, toast, scope) { x, sink -> a.widgets.downloadRender(project, w.id, x.name, sink) }(s) } },
            onFail = { w, on -> if (!on) failed.remove(w.id) else if (w.id !in failed) failed.add(w.id) },
        ),
    )
}

/**
 * The Widgets tab (O6, 3.8): on a tablet a 232 list on --bg1 (the group "In the top bar" first, then
 * "Widgets"), beside the stage on --bg0 with its 40 bar of small ghost buttons over the widget; on the phone the
 * list is a strip of chips and the bar's buttons are in its "…" sheet.
 */
@Composable
fun PanelsScreen(state: PanelsState, events: PanelsEvents = PanelsEvents()) = DsTheme {
    val phone = dsPhone()
    Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        state.note?.let { n ->
            DsAlertLine(if (n.error) DsAlertTone.Bad else DsAlertTone.Done, n.text, Modifier.padding(DsDimens.S2), actionLabel = "Dismiss", onAction = events.onCloseNote)
        }
        when (val l = state.list) {
            Load.Loading -> WidgetEmpty("Loading widgets…")
            is Load.Failed -> NotLoaded("the widgets", l.message, "grid", events.onRetry)
            is Load.Ready -> if (l.value.isEmpty()) {
                if (state.project.isEmpty()) WidgetEmpty("No global widgets yet", "Select a project to see its widgets. Any of them can be made global from here, to show in every project.")
                else WidgetEmpty("No widgets yet", "Claude builds these when something is better seen than read: progress on a long task, a table from a database, a build board. Ask for one, or let it decide.")
            } else if (phone) {
                val order = state.ordered
                DsStrip(
                    order.map { w -> DsChipData(w.id, w.shownTitle, dot = tabChipDot(w, w.id in state.failed), trailing = if (w.needsGrant) ({ WidgetBadge("approve", WidgetTone.Warn) }) else null) },
                    order.indexOfFirst { it.id == state.current?.id }.coerceAtLeast(0),
                    { i -> order.getOrNull(i)?.let { events.onSelect(it.id) } },
                )
                state.current?.let { w -> TabStage(w, state, events, phone = true, Modifier.weight(1f)) }
            } else Row(Modifier.fillMaxSize()) {
                TabList(state, events.onSelect)
                state.current?.let { w -> TabStage(w, state, events, phone = false, Modifier.weight(1f)) }
            }
        }
    }
}

/** A widget's dot as a strip chip's (the phone's list), with its words for a screen reader. */
private fun tabChipDot(w: Widget, failed: Boolean): DsPanelState = DsPanelState(tabDot(w, failed).dot(), tabDotWord(w, failed))

/** The tab's list (wf-tab__list): 232 on --bg1, a hairline on its right, 8 inside; group heads 12 --t3. */
@Composable
private fun TabList(state: PanelsState, onSelect: (String) -> Unit) {
    val groups = tabGroups(state.widgets)
    LazyColumn(
        Modifier.width(DsDimens.WidgetTabList).fillMaxHeight().background(DsColors.Bg1).drawBehind {
            val x = size.width - DsDimens.Hairline.toPx() / 2
            drawLine(DsColors.Line, Offset(x, 0f), Offset(x, size.height), DsDimens.Hairline.toPx())
        },
        contentPadding = PaddingValues(DsDimens.S2),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S05),
    ) {
        groups.forEachIndexed { gi, g ->
            if (g.title.isNotEmpty()) item(key = "~g" + g.title) {
                Text(
                    g.title, style = DsType.Meta,
                    modifier = Modifier.padding(start = DsDimens.S2, end = DsDimens.S2, top = if (gi == 0) DsDimens.S1 else DsDimens.S2, bottom = DsDimens.S1).semantics { heading() },
                )
            }
            items(g.widgets, key = { it.id }) { w ->
                val failed = w.id in state.failed
                val end = tabRowEnd(w, g.title == TOP_BAR_GROUP, failed)
                DsRow(
                    w.shownTitle,
                    lead = { DsStatusDot(tabDot(w, failed).dot(), label = tabDotWord(w, failed)) },
                    onClick = { onSelect(w.id) },
                    selected = w.id == state.current?.id,
                    trailing = end?.let { (word, tone) -> { if (tone != null) WidgetBadge(word, tone) else Text(word, style = DsType.Meta, maxLines = 1, softWrap = false) } },
                )
            }
        }
    }
}

/** The stage (wf-tab__main): the 40 bar (44 on the phone), then the widget, its checks or its history, on --bg0. */
@Composable
private fun TabStage(w: Widget, state: PanelsState, events: PanelsEvents, phone: Boolean, modifier: Modifier) {
    Column(modifier.fillMaxHeight()) {
        TabBar(w, state, events, phone)
        Box(Modifier.weight(1f).fillMaxWidth().background(DsColors.Bg0)) {
            when (state.pane) {
                PanelPane.Checks -> ChecksPane(w, state, events)
                PanelPane.History -> HistoryPane(w, state, events)
                PanelPane.Panel -> if (!w.open) WidgetEmpty("This widget is closed", "Reopen it to see it here and wherever it was placed.") {
                    DsButton("Reopen", { events.onReopen(w) }, variant = DsButtonVariant.Primary, small = true, icon = "rotate-ccw", enabled = state.busy != w.id)
                }
                else androidx.compose.runtime.key(state.project, w.id) { PanelFrame(state.project, w.id, "tab", Modifier.fillMaxSize(), reloadKey = state.reloadKey, onFail = { events.onFail(w, it) }) }
            }
        }
    }
}

/** Delete's question (3.8, O6): in the shared dialog, centred on a tablet and a sheet on the phone. */
fun deleteTitle(w: Widget) = "Delete “${w.shownTitle}”?"
const val DELETE_WORDS = "Its source files go too. This cannot be undone."

/** Delete in the shared dialog: its title and words, then Cancel (the default) and Delete (danger: --bad words and the trash icon). */
@Composable
fun DeleteWidgetDialog(w: Widget, onCancel: () -> Unit, onDelete: () -> Unit) {
    DsDialog(onCancel, deleteTitle(w), description = DELETE_WORDS, closeButton = false) { DeleteWidgetButtons(onCancel, onDelete) }
}

/** The dialog's two buttons, at its end. */
@Composable
fun DeleteWidgetButtons(onCancel: () -> Unit, onDelete: () -> Unit) {
    DsFoot(modifier = Modifier.padding(horizontal = DsDimens.S2).padding(top = DsDimens.S1)) { tall ->
        DsButton("Cancel", onCancel, tall)
        DsButton("Delete", onDelete, tall, variant = DsButtonVariant.Danger, icon = "trash")
    }
}

/** One of the bar's actions (the web's tabActions): the tablet's buttons, its "…" and the phone's sheet are drawn from the same list. */
private class TabAct(
    val icon: String,
    val title: String,
    val tip: String,
    val run: () -> Unit,
    val pressed: Boolean? = null,
    val check: Boolean? = null,
    val sheetTitle: String? = null,
    val sheetDesc: String? = null,
    val menu: Boolean = false,
    val danger: Boolean = false,
    val note: String? = null,
    /** Still offered while the widget's last change is on its way (Refresh, Checks, History). */
    val whileBusy: Boolean = false,
    /** One of the stage's three views (the widget, Checks, History): on the phone's sheet a set, the one on ticked. */
    val view: PanelPane? = null,
    /** Only on the phone's sheet (the widget itself, as a view). */
    val phoneOnly: Boolean = false,
)

private fun tabActs(w: Widget, state: PanelsState, events: PanelsEvents, onDelete: () -> Unit, muted: Boolean = false, onMute: () -> Unit = {}): List<TabAct> = buildList {
    if (w.open) add(TabAct("move", "Move to", "Where this widget sits", {}, menu = true))
    add(TabAct("star", keepLabel(w), keepHint(w), { events.onPin(w) }, pressed = w.kept, check = w.kept, sheetTitle = KEEP_TITLE, sheetDesc = KEEP_DESC))
    // Global: shown in every project (and, as a chip, in the top bar everywhere). Going back only from the project it came from.
    when {
        !w.global -> add(TabAct("globe", "Make global", "Show this widget in every project. As a top bar chip it then stays there across projects and chats.", { events.onGlobal(w, true) }))
        w.home.isEmpty() || w.home == panelKey(state.project) -> add(TabAct("globe", "Global", "Global: shown in every project. Tap to keep it in this project only.", { events.onGlobal(w, false) }, pressed = true))
        else -> add(TabAct("globe", "", "A global widget. Open the project it came from to make it project-only again.", {}, note = "global \u00B7 from ${w.home}"))
    }
    add(TabAct("refresh", "Refresh", "Load it again", { events.onReload() }, whileBusy = true))
    // A native widget's sounds and speech, off on this device (4.5).
    if (w.isNative) add(TabAct("volume-x", "Mute", "Mute this widget's sounds and speech on this device", onMute, pressed = muted, check = muted, sheetTitle = MUTE_TITLE, whileBusy = true))
    // The phone's sheet has the widget itself as a row too: the three views as a set (the web's).
    add(TabAct("grid", "Widget", "The widget", { if (state.pane != PanelPane.Panel) events.onPane(PanelPane.Panel) }, whileBusy = true, view = PanelPane.Panel, phoneOnly = true))
    add(TabAct("eye", "Checks", "The screenshots from Claude’s last check of this widget", { events.onPane(PanelPane.Checks) }, pressed = state.pane == PanelPane.Checks, whileBusy = true, view = PanelPane.Checks))
    add(TabAct("history", "History", "Earlier versions", { events.onPane(PanelPane.History) }, pressed = state.pane == PanelPane.History, whileBusy = true, view = PanelPane.History))
    if (w.open) add(TabAct("x", "Close", "Close this widget (it can be reopened)", { events.onClose(w) }))
    else add(TabAct("rotate-ccw", "Reopen", "Show this widget again", { events.onReopen(w) }))
    add(TabAct("trash", "Delete", "Delete this widget and its files", onDelete, danger = true))
}

/**
 * The stage's bar (wf-tab__bar): the title 13/500, then small ghost buttons at the end, 4 apart (a global widget
 * from another project has its "global · from" badge in Global's place). The buttons that do not fit go into "…"
 * at the bar's end, in the bar's order, the title keeping up to 120 of its width (never cut off, never scrolled);
 * the phone has them all in its "…" sheet, the same actions in the same words.
 */
@Composable
private fun TabBar(w: Widget, state: PanelsState, events: PanelsEvents, phone: Boolean) {
    val busy = state.busy == w.id
    var more by remember(w.id) { mutableStateOf(phone && state.moreOpen) }
    // Move to's places: from the bar's own button ([barMoving], a tablet), or from its row in "…" ([moving]: the
    // tablet's submenu beside the row, the phone sheet's next step). Apart, so a button folded out of sight
    // never opens a menu of its own.
    var barMoving by remember(w.id) { mutableStateOf(!phone && state.moreOpen) }
    var moving by remember(w.id) { mutableStateOf(state.moving) }
    var deleting by remember(w.id) { mutableStateOf(state.deleting) }
    val ctx = LocalContext.current
    val muteIn = muteScope(w, state.project)
    val muted = w.isNative && WidgetMutes.muted(ctx, muteIn, w.id)
    val all = tabActs(w, state, events, onDelete = { deleting = true }, muted = muted, onMute = { WidgetMutes.set(ctx, muteIn, w.id, !muted) })
    val acts = all.filter { !it.phoneOnly }
    val move = { slot: String -> moving = false; barMoving = false; more = false; events.onSlot(w, slot) }
    Box(
        Modifier.fillMaxWidth().height(if (phone) DsDimens.WidgetTabBarPhone else DsDimens.WidgetTabBar).background(DsColors.Bg0).drawBehind {
            val y = size.height - DsDimens.Hairline.toPx() / 2
            drawLine(DsColors.Line, Offset(0f, y), Offset(size.width, y), DsDimens.Hairline.toPx())
        }.padding(start = DsDimens.S3, end = DsDimens.S2),
    ) {
        val title: @Composable () -> Unit = { Text(w.shownTitle, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        // The phone: the title, then "…" with every action (its sheet).
        if (phone) Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            Box(Modifier.weight(1f)) { title() }
            DsIconButton("more", "More", { more = true }, open = more)
        }
        else BarFold(
            title, acts.size,
            button = { i ->
                val a = acts[i]
                when {
                    a.note != null -> WidgetBadge(a.note, WidgetTone.Neutral, Modifier.semantics { contentDescription = a.note + ". " + a.tip })
                    a.menu -> Box {
                        Bar(a.title, a.icon, a.tip, enabled = !busy) { barMoving = true }
                        DsMenu(barMoving, { barMoving = false }, title = "Move to") { TabMoveItems(w, move) }
                    }
                    a.danger -> DsButton(a.title, a.run, variant = DsButtonVariant.GhostDanger, small = true, icon = a.icon, enabled = !busy, hint = a.tip)
                    else -> Bar(a.title, a.icon, a.tip, on = a.pressed == true, enabled = !busy || a.whileBusy, onClick = a.run)
                }
            },
            more = { from ->
                Box {
                    DsIconButton("more", "More", { more = true }, open = more)
                    DsMenu(more, { more = false; moving = false }, alignEnd = true) {
                        for (a in acts.drop(from)) TabActMenuItem(w, a, busy, moving, { moving = it }, { more = false }, move)
                    }
                }
            },
        )
    }
    if (phone && more) TabMoreSheet(w, all, state.pane, events, busy, moving, { moving = it }, onDismiss = { more = false; moving = false }, move)
    if (deleting) DeleteWidgetDialog(w, onCancel = { deleting = false }, onDelete = { deleting = false; events.onDelete(w) })
}

/** Move to's places in a menu, the current one ticked. */
@Composable
private fun ColumnScope.TabMoveItems(w: Widget, move: (String) -> Unit) {
    for ((slot, label) in movableSlots(w)) DsMenuItem(label, { move(slot) }, selected = slot == w.slot)
}

/** One of the bar's actions as a row of its "…" menu (a tablet's bar too narrow for it). */
@Composable
private fun ColumnScope.TabActMenuItem(w: Widget, a: TabAct, busy: Boolean, moving: Boolean, onMove: (Boolean) -> Unit, close: () -> Unit, move: (String) -> Unit) {
    when {
        a.note != null -> DsMenuItem(a.note, {}, tick = false, icon = "globe", unavailable = true, description = a.tip)
        a.menu -> Box {
            DsMenuItem(a.title + "…", { onMove(!moving) }, tick = false, icon = a.icon, selected = if (moving) true else null, trailing = { DsSubmenuChevron() })
            DsMenu(moving, { onMove(false) }, title = "Move to", beside = true) { TabMoveItems(w, move) }
        }
        a.check != null -> DsMenuItem(a.sheetTitle ?: a.title, a.run, tick = false, icon = a.icon, checked = a.check, description = a.sheetDesc, unavailable = busy)
        else -> DsMenuItem(a.title, { close(); a.run() }, tick = false, icon = a.icon, danger = a.danger, unavailable = busy && !a.whileBusy)
    }
}

/**
 * The bar's line: the title first (margin-right auto), then the [count] buttons at the end, 4 apart. When they do
 * not all fit, the last ones go into "…" ([more], told the first folded one), from the end, the title keeping up to
 * its first 120; the title takes what is left. Measured again only when the bar's width or its buttons change.
 */
@Composable
private fun BarFold(title: @Composable () -> Unit, count: Int, button: @Composable (Int) -> Unit, more: @Composable (Int) -> Unit) {
    SubcomposeLayout(Modifier.fillMaxSize()) { c ->
        val gap = DsDimens.S1.roundToPx()
        val loose = Constraints(maxHeight = c.maxHeight)
        val t = subcompose("t", title)
        val keep = minOf(t.firstOrNull()?.maxIntrinsicWidth(c.maxHeight) ?: 0, DsDimens.WidgetTabTitleMin.roundToPx())
        val bs = (0 until count).map { i -> subcompose("b$i") { button(i) }.map { it.measure(loose) } }
        val ws = bs.map { p -> p.maxOfOrNull { it.width } ?: 0 }
        val room = c.maxWidth - keep - gap
        fun width(k: Int) = ws.take(k).sum() + gap * (ws.take(k).count { it > 0 } - 1).coerceAtLeast(0)
        val all = width(count) <= room
        // "…"'s width, measured on a plain button of the same size (the real one, with its menu, is composed once).
        val probe = if (all) 0 else subcompose("m-probe") { DsIconButton("more", "More", {}) }.maxOfOrNull { it.measure(loose).width } ?: 0
        val shown = if (all) count else (count downTo 0).first { k -> width(k) + (if (k > 0) gap else 0) + probe <= room || k == 0 }
        val mp = if (shown < count) subcompose("m") { more(shown) }.map { it.measure(loose) } else emptyList()
        val used = width(shown) + (if (mp.isNotEmpty()) (if (shown > 0) gap else 0) + mp.maxOf { it.width } else 0)
        val tp = t.map { it.measure(Constraints(maxWidth = (c.maxWidth - used - gap).coerceAtLeast(0), maxHeight = c.maxHeight)) }
        layout(c.maxWidth, c.maxHeight) {
            tp.forEach { it.placeRelative(0, (c.maxHeight - it.height) / 2) }
            var x = c.maxWidth - used
            for (k in 0 until shown) {
                if (ws[k] == 0) continue
                bs[k].forEach { it.placeRelative(x, (c.maxHeight - it.height) / 2) }
                x += ws[k] + gap
            }
            mp.forEach { it.placeRelative(c.maxWidth - it.width, (c.maxHeight - it.height) / 2) }
        }
    }
}

/** A small ghost button of the bar; [on] (Kept, Global, the open pane) on --bg3 with no outline, as the web's wf-tab__acts. */
@Composable
private fun Bar(text: String, icon: String, hint: String? = null, on: Boolean = false, enabled: Boolean = true, onClick: () -> Unit) {
    DsButton(text, onClick, variant = DsButtonVariant.Ghost, small = true, icon = icon, enabled = enabled, hint = hint, on = on)
}

/**
 * The bar's actions as the phone's "…" sheet (the web's): Move to… (its next step: the back row, then the places),
 * Keep with its switch, Make global, Refresh, the widget, Checks and History (a set, the one on ticked), Close or
 * Reopen, Delete last.
 */
@Composable
private fun TabMoreSheet(w: Widget, acts: List<TabAct>, pane: PanelPane, events: PanelsEvents, busy: Boolean, moving: Boolean, onMove: (Boolean) -> Unit, onDismiss: () -> Unit, move: (String) -> Unit) {
    DsBottomSheet(onDismiss = onDismiss, title = if (moving) "Move to" else w.shownTitle) {
        if (moving) {
            DsSheetRow("chevron-left", w.shownTitle, { onMove(false) })
            DsSheetSeparator()
            for ((slot, label) in movableSlots(w)) DsSheetRow(null, label, { move(slot) }, ticked = slot == w.slot, tickAtEnd = true)
            return@DsBottomSheet
        }
        for (a in acts) when {
            a.note != null -> DsSheetRow("globe", a.note, {}, unavailable = true, description = a.tip)
            a.menu -> DsSheetRow(a.icon, a.title + "…", { onMove(true) }, enabled = !busy, chevron = true)
            a.check != null -> DsSheetRow(a.icon, a.sheetTitle ?: a.title, a.run, checked = a.check, description = a.sheetDesc, enabled = !busy)
            // The widget, Checks, History: the one on ticked; a tap on it keeps it.
            a.view != null -> DsSheetRow(a.icon, a.title, { onDismiss(); if (pane != a.view) events.onPane(a.view) }, ticked = pane == a.view, tickAtEnd = true)
            else -> DsSheetRow(a.icon, a.title, { onDismiss(); a.run() }, danger = a.danger, enabled = !busy || a.whileBusy)
        }
    }
}

/** An empty or closed state (wf-empty): the title 13/500 --t1, the words 12.5 --t2 at most 360, centred; then its buttons. */
@Composable
fun WidgetEmpty(title: String, body: String? = null, modifier: Modifier = Modifier, actions: (@Composable () -> Unit)? = null) {
    Column(
        modifier.fillMaxSize().heightIn(min = StageMinH).padding(horizontal = DsDimens.S4, vertical = DsDimens.S6),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(DsDimens.S1, Alignment.CenterVertically),
    ) {
        Text(title, style = DsType.Label, textAlign = TextAlign.Center)
        if (body != null) Text(body, style = DsType.Desc, textAlign = TextAlign.Center, modifier = Modifier.widthIn(max = DsDimens.EmptyMaxW))
        if (actions != null) Row(Modifier.padding(top = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) { actions() }
    }
}

/**
 * Checks (wf-tab__side): a card, "What Claude saw when it last checked this widget", and the pictures in a row that
 * scrolls sideways, as the web's shotsNode; a tap opens one large in the shared viewer, through all of them.
 */
@Composable
private fun ChecksPane(w: Widget, state: PanelsState, events: PanelsEvents) {
    var large by remember(w.id) { mutableStateOf<Int?>(null) }
    val shots = state.shots.valueOrNull.orEmpty()
    val path: (PanelShot) -> String? = { events.shotPath(w, it)?.let { p -> p + "&t=" + state.shotsAt } }
    large?.let { i ->
        if (i < shots.size) ShotsLarge(shots, i, path, events.saveShot?.let { save -> { s: PanelShot -> save(w, s) } }) { large = null }
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        DsCard {
            Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Text("What Claude saw when it last checked this widget", style = DsType.Label)
                when (val s = state.shots) {
                    Load.Loading -> Unit
                    is Load.Failed -> WidgetAlert(s.message)
                    is Load.Ready -> if (s.value.isEmpty()) Text("No check has been run yet. Claude renders a widget with widget_render before calling it done.", style = DsType.Desc)
                    else ShotsRow(s.value, path) { large = it }
                }
            }
        }
    }
}

/**
 * The check pictures in a row that scrolls sideways (wf-shots): each 150 high (180 on the phone) on --bg0 under a
 * --line edge, its frame and state under it in mono 12 --t3. A tap opens it large.
 */
@Composable
internal fun ShotsRow(shots: List<PanelShot>, path: (PanelShot) -> String?, modifier: Modifier = Modifier, phone: Boolean = dsPhone(), onOpen: (Int) -> Unit) {
    val h = if (phone) MdDimens.ShotHPhone else MdDimens.ShotH
    Row(
        modifier.horizontalScroll(rememberScrollState()).padding(horizontal = DsDimens.S05, vertical = DsDimens.S1),
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        shots.forEachIndexed { i, s ->
            val img = rememberServerImage(path(s), 1200)
            Column(
                Modifier.clip(DsDimens.ShapeCtl).clickable(enabled = img != null, onClickLabel = "Open ${s.label} large") { onOpen(i) }
                    .semantics { contentDescription = "Render: ${s.label}, open it large" },
                verticalArrangement = Arrangement.spacedBy(DsDimens.S1),
            ) {
                val ratio = img?.let { it.width.toFloat() / it.height.coerceAtLeast(1) } ?: MdDimens.ShotRatio
                Box(
                    Modifier.height(h).aspectRatio(ratio.coerceIn(MdDimens.ShotRatioMin, MdDimens.ShotRatioMax)).clip(DsDimens.ShapeCtl)
                        .background(DsColors.Bg0).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl),
                    contentAlignment = Alignment.Center,
                ) {
                    if (img != null) Image(img, contentDescription = null, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
                    else DsIcon("image", size = DsDimens.IconSheet, tint = DsColors.T3)
                }
                Text(
                    s.label, style = DsType.Meta.copy(fontFamily = DsType.Mono, color = DsColors.T3), maxLines = 1, overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.widthIn(max = h * ratio.coerceIn(MdDimens.ShotRatioMin, MdDimens.ShotRatioMax)),
                )
            }
        }
    }
}

/** A widget's check renders large in the shared media viewer, from the one tapped: zoom, previous and next, Download. */
@Composable
private fun ShotsLarge(shots: List<PanelShot>, start: Int, path: (PanelShot) -> String?, save: ((PanelShot) -> Unit)? = null, onClose: () -> Unit) {
    PictureViewer(
        count = shots.size, start = start, path = { path(shots[it]) }, caption = { shots[it].label }, onClose = onClose,
        onDownload = save?.let { sv -> { i: Int -> sv(shots[i]) } },
    )
}

/** Saves a check render to the phone's downloads, and says where it went. */
private fun saveShotFile(
    ctx: Context, toast: (String) -> Unit, scope: kotlinx.coroutines.CoroutineScope,
    fetch: suspend (PanelShot, java.io.OutputStream) -> mv.obitech.crundi.api.DownloadInfo,
): (PanelShot) -> Unit = { s ->
    scope.launch {
        runCatching { mv.obitech.crundi.Downloads.save(ctx, s.name + ".png", "image/png") { sink -> fetch(s, sink) } }
            .onSuccess { toast("Saved ${it.name} to ${it.where}") }
            .onFailure { toast("Download failed: " + mv.obitech.crundi.api.errorText(it)) }
    }
}

/** History: each version in a row of a card (v3, when, Restore), the newest marked current. */
@Composable
private fun HistoryPane(w: Widget, state: PanelsState, events: PanelsEvents) {
    when (val v = state.versions) {
        Load.Loading -> Unit
        is Load.Failed -> WidgetAlert(v.message, Modifier.padding(top = DsDimens.S3))
        is Load.Ready -> if (v.value.isEmpty()) WidgetEmpty("No versions yet", "Each time Claude saves this widget, the earlier version is kept here.")
        else Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(DsDimens.S3)) {
            DsCard {
                Column {
                    v.value.forEachIndexed { i, ver ->
                        Row(Modifier.fillMaxWidth().heightIn(min = DsDimens.RowH), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                            Text("v${ver.version}", style = DsType.Label.merge(DsType.Figures))
                            Text(Fmt.date(ver.at), style = DsType.Meta, modifier = Modifier.weight(1f))
                            if (i == 0) WidgetBadge("current")
                            else DsButton("Restore", { events.onRestore(w, ver.version) }, small = true, icon = "rotate-ccw", enabled = state.busy != w.id)
                        }
                    }
                }
            }
        }
    }
}

// ─────────────────────────── A widget's pane ───────────────────────────

/** Which widget a widget pane shows, kept on the phone by the pane's key (the cell holds none until one is picked). */
private fun paneChoice(ctx: Context) = ctx.getSharedPreferences("crundi-panel-panes", Context.MODE_PRIVATE)

/** A widget pane. [cell].data: widgetId (empty: the picker). */
@Composable
fun PanelPane(cell: WbCell?) {
    val ctx = LocalContext.current
    val api = LocalAppServices.current.api
    val project = currentPanelProject()
    val scope = rememberCoroutineScope()
    val key = cell?.key.orEmpty()
    val workbench = LocalWorkbench.current
    var chosen by remember(key) { mutableStateOf(cell?.data?.get("widgetId")?.ifEmpty { null } ?: paneChoice(ctx).getString(key, null)) }
    val list = rememberPanelList(project)
    val id = chosen
    if (id != null && list.value.valueOrNull?.let { l -> l.none { it.id == id } } != true) {
        PanelFrame(project, id, "cell", Modifier.fillMaxSize())
        return
    }
    var error by remember { mutableStateOf<String?>(null) }
    PanelPicker(
        list.value, project, error,
        onPick = { w ->
            // As the web: the widget is placed in the workbench (opened if it was
            // closed) and this chooser's place goes to its own pane. Without a
            // workbench (a stand-alone screen) it simply shows here.
            val wb = workbench
            scope.launch {
                try { api?.widgets?.update(project, w.id, slot = "cell", closed = false) } catch (e: ApiException) { error = "Could not open the widget: " + errorText(e); return@launch }
                if (wb != null && key.isNotEmpty()) wb.swapPicker(key, w.id, w.title)
                else { chosen = w.id; if (key.isNotEmpty()) paneChoice(ctx).edit().putString(key, w.id).apply() }
            }
        },
        onRetry = list::reload,
    )
}

/** The pane's chooser (wf-pick, 3.7; its header says "Choose a widget"): a row per widget, "approve" when it waits, where it sits a --t3 word on the right. */
@Composable
fun PanelPicker(list: Load<List<Widget>>, project: String, error: String? = null, onPick: (Widget) -> Unit = {}, onRetry: () -> Unit = {}) = DsTheme {
    Box(Modifier.fillMaxSize().background(DsColors.Bg1)) {
        when (list) {
            Load.Loading -> WidgetEmpty("Loading widgets…")
            is Load.Failed -> NotLoaded("the widgets", list.message, "grid", onRetry)
            is Load.Ready -> if (list.value.isEmpty()) WidgetEmpty(
                if (project.isEmpty()) "No global widgets yet" else "No widgets in this project yet",
                "Ask Claude for one in a chat: “make a widget showing…”, or “show me a live widget of this task”.",
            ) else LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                if (error != null) item { WidgetAlert(error) }
                items(list.value.sortedByDescending { it.updatedMs() }, key = { it.id }) { w ->
                    val here = placeOf(w) == "cell"
                    DsRow(
                        w.shownTitle,
                        lead = { DsIcon("grid", size = DsDimens.IconRow, tint = DsColors.T3) },
                        onClick = { onPick(w) },
                        enabled = !here,
                        // Its place said once, on the right; "approve" before it while it waits (as the web's).
                        trailing = {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                                if (w.needsGrant) WidgetBadge("approve", WidgetTone.Warn)
                                Text(pickerWord(w), style = DsType.Meta, maxLines = 1, softWrap = false)
                            }
                        },
                    )
                }
            }
        }
    }
}

/** The widget rows of a widget pane's "…" on a tablet (3.7): Move to… (a submenu beside it), Open in the Widgets tab, Keep. */
@Composable
fun ColumnScope.WidgetPaneMenuItems(widgetId: String, done: () -> Unit) {
    val project = currentPanelProject()
    val w = rememberPanelList(project).value.valueOrNull?.firstOrNull { it.id == widgetId } ?: return
    val ops = rememberWidgetOps(project)
    var moving by remember { mutableStateOf(false) }
    WidgetMoveMenuItem(w, ops, moving, { moving = it }, done)
    DsMenuItem("Open in the Widgets tab", { done(); ops.openTab(w) }, tick = false, icon = "grid")
    DsMenuItem(KEEP_TITLE, { ops.keep(w) }, checked = w.kept, tick = false, icon = "star", description = KEEP_DESC)
    WidgetMuteMenuItem(w, project)
}

/** A widget pane's header badge, after its title: "approve" while the widget waits for the person (the web's pane head). */
@Composable
fun WidgetPaneBadge(widgetId: String) {
    val w = rememberPanelList(currentPanelProject()).value.valueOrNull?.firstOrNull { it.id == widgetId } ?: return
    if (w.needsGrant) WidgetBadge("approve", WidgetTone.Warn)
}

/**
 * The same rows in a widget pane's sheet on the phone; Move to… ([onMove]) turns the sheet to its next step,
 * [WidgetPaneMoveRows], in the same sheet.
 */
@Composable
fun ColumnScope.WidgetPaneSheetRows(widgetId: String, onMove: () -> Unit, done: () -> Unit) {
    val project = currentPanelProject()
    val w = rememberPanelList(project).value.valueOrNull?.firstOrNull { it.id == widgetId } ?: return
    val ops = rememberWidgetOps(project)
    DsSheetRow("move", "Move to…", onMove, chevron = true)
    DsSheetRow("grid", "Open in the Widgets tab", { done(); ops.openTab(w) })
    DsSheetRow("star", KEEP_TITLE, { ops.keep(w) }, checked = w.kept, description = KEEP_DESC)
    WidgetMuteSheetRow(w, project)
}

/** A widget pane's sheet at Move to's step: the back row ("‹ <the widget>"), then the places. */
@Composable
fun ColumnScope.WidgetPaneMoveRows(widgetId: String, onBack: () -> Unit, done: () -> Unit) {
    val project = currentPanelProject()
    val w = rememberPanelList(project).value.valueOrNull?.firstOrNull { it.id == widgetId } ?: return
    WidgetMoveSheetRows(w, rememberWidgetOps(project), onBack, done)
}

// ─────────────────────────── Chat dock ───────────────────────────

/**
 * A chat with its docked widgets (the web's syncDock): above the conversation, the dock taking at most 44% of the
 * chat's height; on a tablet, a chat 900 or wider has them in a column beside the messages instead (wf-docked--side:
 * min(400, 42%) wide, inset 8 but on its left). The conversation keeps its place in the tree either way, so turning
 * the tablet never rebuilds the chat. For ui.chats to wrap its chat in: WithPanelDock(chatId) { ChatContent() }.
 */
@Composable
fun WithPanelDock(chatId: String, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val project = currentPanelProject()
    val list = rememberPanelList(project)
    val docked = list.value.valueOrNull.orEmpty().filter { it.chat == chatId && it.open && it.slot == "dock" }
    val phone = dsPhone()
    BoxWithConstraints(modifier.fillMaxSize()) {
        val side = !phone && maxWidth >= DsDimens.DockSideFrom
        val dockW = minOf(DsDimens.DockSideMax, maxWidth * 0.42f)
        val maxDock = if (side) maxHeight else maxHeight * 0.44f
        androidx.compose.ui.layout.Layout(
            content = {
                Box { content() }
                if (docked.isNotEmpty()) PanelDock(project, docked, maxDock, side = side)
            },
            modifier = Modifier.fillMaxSize(),
        ) { ms, c ->
            val main = ms[0]
            val dock = ms.getOrNull(1)
            when {
                dock == null -> { val p = main.measure(c); layout(c.maxWidth, c.maxHeight) { p.place(0, 0) } }
                side -> {
                    val w = dockW.roundToPx().coerceAtMost(c.maxWidth)
                    val d = dock.measure(Constraints.fixed(w, c.maxHeight))
                    val m = main.measure(Constraints.fixed(c.maxWidth - w, c.maxHeight))
                    layout(c.maxWidth, c.maxHeight) { m.place(0, 0); d.place(c.maxWidth - w, 0) }
                }
                else -> {
                    val d = dock.measure(Constraints(maxWidth = c.maxWidth, minWidth = c.maxWidth, maxHeight = maxDock.roundToPx()))
                    val m = main.measure(Constraints.fixed(c.maxWidth, (c.maxHeight - d.height).coerceAtLeast(0)))
                    layout(c.maxWidth, c.maxHeight) { d.place(0, 0); m.place(0, d.height) }
                }
            }
        }
    }
}

/**
 * The dock (3.5): one card per widget, inset 8, at most [maxHeight] together (the cap of 44% above the messages).
 * A card waiting for approval goes first (its frame is not rebuilt: its key moves), the column back at its top;
 * once it is approved and back in its place, the column follows it there. Each card's header: grid, title (a tap
 * collapses it), meta, "approve" (a button that brings the approval line into view, opening a folded card first),
 * "…" (Move to, Collapse or Expand, Open in the Widgets tab, Keep) and Close. [side]: the column beside the
 * messages, where a lone open card fills it and otherwise each card is as tall as its content.
 */
@Composable
fun PanelDock(project: String, docked: List<Widget>, maxHeight: Dp, modifier: Modifier = Modifier, side: Boolean = false) = DsTheme {
    val ops = rememberWidgetOps(project)
    val scroll = rememberScrollState()
    val order = docked.sortedBy { if (it.needsGrant) 0 else 1 }
    val lone = side && docked.size == 1 && !docked[0].collapsed
    // Where each card sits in the column (plain bookkeeping, read only to scroll: nothing redraws by it).
    val tops = remember { HashMap<String, Int>() }
    val waiting = docked.filter { it.needsGrant }.map { it.id }.toSet()
    val seen = remember { mutableListOf<Set<String>>() }
    LaunchedEffect(waiting) {
        val before = seen.lastOrNull() ?: waiting
        seen.clear(); seen += waiting
        if ((waiting - before).isNotEmpty()) scroll.scrollTo(0)
        else (before - waiting).firstOrNull()?.let { id ->
            // After the card is back in its place: one frame for the new order's layout.
            androidx.compose.runtime.withFrameNanos { }
            tops[id]?.let { scroll.scrollTo(it) }
        }
    }
    Column(
        modifier.fillMaxWidth().heightIn(max = maxHeight).background(DsColors.Bg0)
            .then(if (lone) Modifier.fillMaxHeight() else Modifier.verticalScroll(scroll))
            .then(if (side) Modifier.padding(bottom = DsDimens.S2) else Modifier),
    ) {
        for (w in order) androidx.compose.runtime.key(w.id) {
            var collapsed by remember(w.id, w.collapsed) { mutableStateOf(w.collapsed) }
            var said by remember(w.id) { mutableStateOf<String?>(null) }
            val meta = rememberWidgetMeta(project, w, said)
            val grant = rememberGrantView()
            val toggle = { c: Boolean -> collapsed = c; ops.collapse(w, c) }
            WidgetCardFrame(
                WidgetFrameKind.Dock,
                Modifier.onPlaced { tops[w.id] = it.positionInParent().y.toInt() }.then(if (lone) Modifier.weight(1f) else Modifier),
                collapsed = collapsed, side = side,
                head = {
                    WidgetHead(
                        w.shownTitle, meta, approve = w.needsGrant,
                        onTitle = { toggle(!collapsed) }, titleAction = if (collapsed) "Expand" else "Collapse",
                        onApprove = { grant.show { if (collapsed) toggle(false) } },
                    ) {
                        WidgetMoreButton(w, DockMore, ops, collapsed, onCollapse = toggle)
                        DsIconButton("x", "Close widget", { ops.close(w) }, row = true)
                    }
                },
            ) {
                if (lone) PanelFrame(project, w.id, "dock", Modifier.fillMaxWidth().weight(1f), onSaid = { said = it }, grantInView = grant.requester)
                else PanelFrame(project, w.id, "dock", Modifier.fillMaxWidth(), autoHeight = true, maxHeight = (maxHeight - DsDimens.WidgetHead - DsDimens.S2).coerceAtLeast(StageMinH), onSaid = { said = it }, grantInView = grant.requester)
            }
        }
    }
}

// ─────────────────────────── Inline in the transcript ───────────────────────────

/**
 * A widget opened inline (3.6): a card in the transcript where its widget_open call is, at most 460 wide and as
 * tall as its content up to 460. Header: grid, title, meta, "…" (Move to, Open in the Widgets tab), then Open as
 * a pane, which moves it to a workbench pane beside its [chat]. It has no Close: it is part of the transcript.
 * While it is a pane ([inlineInPane]) the card is its header only: the meta "In a pane" and Go to pane in place of
 * Open as a pane, its frame removed so the widget never runs twice (the web's inlineNode).
 */
@Composable
fun InlineWidgetCard(project: String, id: String, modifier: Modifier = Modifier, chat: String? = null) = DsTheme {
    val list = rememberPanelList(project)
    val known = list.value.valueOrNull?.firstOrNull { it.id == id }
    val w = known ?: Widget(id, slot = "inline")
    // Opened as a pane here: the card is its placeholder at once (the widget never runs twice), not when the list
    // comes back; the list's next word decides again.
    var paneNow by remember(id, list.value) { mutableStateOf(false) }
    val ops = rememberWidgetOps(project, chat = chat, onPane = { paneNow = true })
    var said by remember(id) { mutableStateOf<String?>(null) }
    var title by remember(id) { mutableStateOf(w.title) }
    val shown = currentPanelProject()
    val pane = inlineInPane(if (paneNow) known?.copy(slot = "cell", state = "open") else known, project, shown)
    val meta = rememberWidgetMeta(project, w, said)
    val grant = rememberGrantView()
    WidgetCardFrame(
        WidgetFrameKind.Inline, modifier.padding(top = DsDimens.S2, bottom = DsDimens.S05), collapsed = pane,
        head = {
            WidgetHead(w.title.ifEmpty { title.ifEmpty { WIDGET_FALLBACK } }, if (pane) IN_A_PANE else meta, approve = w.needsGrant, onApprove = if (pane) null else ({ grant.show() })) {
                WidgetMoreButton(w, InlineMore, ops)
                if (pane) DsIconButton("split-right", "Go to pane", { ops.goToPane(w) }, row = true)
                else DsIconButton("maximize", "Open as a pane", { ops.openAsPane(w) }, row = true)
            }
        },
    ) {
        if (!pane) PanelFrame(project, id, "inline", Modifier.fillMaxWidth(), autoHeight = true, maxHeight = DsDimens.WidgetInlineMax, onMeta = { title = it.title }, onSaid = { said = it }, grantInView = grant.requester)
    }
}

/** The pictures of Claude's last check of a widget, under its widget_render call (the web's shotsNode): a row of thumbnails, each with its frame's name. */
@Composable
fun WidgetShotsRow(project: String, id: String, modifier: Modifier = Modifier) = DsTheme {
    val api = LocalAppServices.current.api
    val load = rememberLoad(api, project, id) { parseShots(api?.widgets?.renders(project, id)) }
    val (shots, at) = load.value.valueOrNull ?: return@DsTheme
    if (shots.isEmpty()) return@DsTheme
    var large by remember(id) { mutableStateOf<Int?>(null) }
    val ctx = LocalContext.current
    val toast = mv.obitech.crundi.ui.workspace.rememberToast()
    val scope = rememberCoroutineScope()
    val path: (PanelShot) -> String? = { s -> api?.widgets?.renderImagePath(project, id, s.name)?.let { p -> "$p&t=$at" } }
    large?.let {
        ShotsLarge(shots, it, path, api?.let { a -> saveShotFile(ctx, toast, scope) { s, sink -> a.widgets.downloadRender(project, id, s.name, sink) } }) { large = null }
    }
    ShotsRow(shots, path, modifier.padding(top = DsDimens.S2)) { large = it }
}

// ─────────────────────────── Top bar chips ───────────────────────────

/**
 * A widget chip opened (3.4): on a tablet the card frame floating under the top bar (440 × 560, the menu's
 * surface and the one shadow), on the phone a sheet; with "Widgets n" the list of chips first ("All widgets"
 * opens the tab). For the shell: show it from ShellCallbacks.onChip.
 */
@Composable
fun PanelChipsPopover(onDismiss: () -> Unit, startOpen: String? = null, onOpenTab: () -> Unit = {}) {
    val project = currentPanelProject()
    val list = rememberPanelList(project)
    val chips = list.value.valueOrNull.orEmpty().filter { it.isChip }
    val values = rememberChipValues(project, chips)
    // A chip of the top bar opens straight on its own widget ([startOpen]); "Widgets n" opens the list.
    var open by remember(startOpen) { mutableStateOf(startOpen) }
    val ops = rememberWidgetOps(project, after = list::reload)
    val phone = dsPhone()
    val card: @Composable (Modifier) -> Unit = { m ->
        ChipsPopoverCard(
            chips, values, chips.firstOrNull { it.id == open }, project, m,
            onChip = { open = it.id }, onBack = { open = null }, onClose = onDismiss,
            onOpenTab = { onDismiss(); onOpenTab() }, ops = ops, phone = phone,
            loading = list.value is Load.Loading,
        )
    }
    if (phone) DsTheme { DsBottomSheet(onDismiss = onDismiss) { card(Modifier) } }
    else Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        DsTheme {
            Box(Modifier.fillMaxSize().clickable(indication = null, interactionSource = null, onClick = onDismiss), contentAlignment = Alignment.TopEnd) {
                // Taps on the card stay with it: only a tap outside closes it.
                card(Modifier.padding(top = DsDimens.TopBar + DsDimens.S2, end = DsDimens.S3).pointerInput(Unit) { detectTapGestures { } })
            }
        }
    }
}

/**
 * The chip's card (3.4): the card frame's header (grid, title, meta, "…" with Move to, Open in the Widgets tab and
 * Keep, then Close) over the widget; or, with nothing [open], the chips as rows and "All widgets". On a [phone]
 * the same parts fill a sheet. Stateless, for screenshots.
 */
@Composable
fun ChipsPopoverCard(
    chips: List<Widget>, values: Map<String, String>, open: Widget?, project: String, modifier: Modifier = Modifier,
    onChip: (Widget) -> Unit = {}, onBack: () -> Unit = {}, onClose: () -> Unit = {}, onOpenTab: () -> Unit = {},
    ops: WidgetOps = WidgetOps.None, phone: Boolean = dsPhone(), loading: Boolean = false,
) = DsTheme {
    var said by remember(open?.id) { mutableStateOf<String?>(null) }
    val meta = rememberWidgetMeta(project, open, said)
    val grant = rememberGrantView()
    val head: @Composable () -> Unit = {
        // Its 14 grid centred in the rows' 18 icon column, so every icon centre sits on one line (F87).
        WidgetHead(open?.shownTitle ?: "Widgets", if (open != null) meta else "", approve = open?.needsGrant == true, onApprove = { grant.show() }, iconBox = DsDimens.IconSheet) {
            if (open != null) {
                DsIconButton("chevron-left", "Back to the widgets", onBack, row = true)
                WidgetMoreButton(open, PopMore, ops)
            }
            DsIconButton("x", "Close", onClose, row = true)
        }
    }
    val body: @Composable ColumnScope.() -> Unit = {
        if (open != null) androidx.compose.runtime.key(project, open.id) { PanelFrame(project, open.id, "chip", if (phone) Modifier.fillMaxWidth().height(DsDimens.WidgetPopH - DsDimens.WidgetHead) else Modifier.fillMaxWidth().weight(1f), onSaid = { said = it }, grantInView = grant.requester) }
        else if (!loading) Column(Modifier.padding(bottom = DsDimens.S2)) {
            if (chips.isEmpty()) Text("No widgets in the top bar. Claude puts small live values here, like a test count or a build status.", style = DsType.Desc, modifier = Modifier.padding(DsDimens.S2))
            for (c in chips) WidgetChipRow(c.title.ifEmpty { WIDGET_FALLBACK }, c.chip?.label.orEmpty(), values[c.id].orEmpty(), c.needsGrant, { onChip(c) })
            DsSheetRow("grid", "All widgets", onOpenTab, chevron = true)
        }
    }
    // The phone: the sheet is the surface (its head, then the widget); a tablet: the floating card.
    if (phone) Column(modifier.fillMaxWidth()) { head(); body() }
    else WidgetCardFrame(
        WidgetFrameKind.Pop,
        modifier.width(DsDimens.WidgetPopW).then(if (open != null) Modifier.height(DsDimens.WidgetPopH) else Modifier.heightIn(max = DsDimens.WidgetPopH)),
        head = head, body = body,
    )
}

/**
 * A chip as a row (the phone's More sheet's Widgets group, O7; the chips list of the popover): grid 18, the title,
 * and on the right its labelled value (the label --t3, the value mono), at most 200; "approve" while it waits.
 */
@Composable
fun WidgetChipRow(title: String, label: String, value: String, approve: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier, face: (@Composable () -> Unit)? = null) {
    DsSheetRow(
        "grid", title, onClick, modifier,
        trailing = when {
            face != null && !approve -> face
            value.isEmpty() && !approve -> null
            else -> ({ WidgetChipValue(title, label, value, approve) })
        },
    )
}

/**
 * A native widget's chip face at the end of a row (the phone's More rows, the tablet's "Widgets n" menu; 6b): its
 * chip.view, at most 200. A face that shows nothing gives way to the labelled value ([label], [value]), as the
 * top bar's chip does (F110); its frame stays in place 0 wide, so a face that comes later still shows.
 */
@Composable
fun WidgetNativeFace(project: String, id: String, title: String, label: String, value: String, style: androidx.compose.ui.text.TextStyle = DsType.SheetRow) {
    var empty by remember(project, id) { mutableStateOf(false) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        PanelFrame(project, id, "chipbar", if (empty) Modifier.width(0.dp) else Modifier.widthIn(max = DsDimens.MoreFaceMaxW), chip = true, onWidth = { empty = it == 0 })
        if (empty) WidgetChipValue(title, label, value, false, style)
    }
}

// ─────────────────────────── Under a widget tool call ───────────────────────────

/** Which widget a done widget tool call shows under it (the web's widgetToolExtra): "inline" or "shots" with its id, or null. */
fun widgetToolExtra(e: mv.obitech.crundi.api.model.ChatEntry): Pair<String, String>? {
    if (e.kind != "tool" || e.status != "done" || e.isError) return null
    val id = (e.input["id"] as? kotlinx.serialization.json.JsonPrimitive)?.content?.lowercase().orEmpty()
    if (id.isEmpty()) return null
    val slot = (e.input["slot"] as? kotlinx.serialization.json.JsonPrimitive)?.content
    return when {
        e.name.endsWith("widget_render") -> "shots" to id
        e.name.endsWith("widget_open") && slot == "inline" -> "inline" to id
        else -> null
    }
}

/**
 * What a chat shows under a widget tool call (3.6): the widget itself when Claude opened it inline, and the
 * pictures of a widget_render check. Nothing for a collaborator (widgets are the owner's).
 */
@Composable
fun WidgetToolExtra(e: mv.obitech.crundi.api.model.ChatEntry, chatProject: String, chatId: String? = null) {
    val (what, id) = widgetToolExtra(e) ?: return
    val api = LocalAppServices.current.api
    val server by remember(api) { api.events.state }.collectAsStateWithLifecycle(api.events.lastState)
    if (server?.role == "collaborator") return
    val project = chatProject.ifEmpty { currentPanelProject() }
    when (what) {
        "inline" -> InlineWidgetCard(project, id, chat = chatId)
        "shots" -> WidgetShotsRow(project, id)
    }
}

// ─── Its own sizes ───

/** A widget's place, at its least. */
private val StageMinH = 120.dp
