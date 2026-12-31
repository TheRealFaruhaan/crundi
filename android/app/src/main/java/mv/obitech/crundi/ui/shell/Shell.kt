package mv.obitech.crundi.ui.shell

import android.content.Context
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import mv.obitech.crundi.R
import mv.obitech.crundi.ui.ds.DsBottomNav
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsConnState
import mv.obitech.crundi.ui.ds.DsConnection
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeycap
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsMeterData
import mv.obitech.crundi.ui.ds.DsMeterKind
import mv.obitech.crundi.ui.ds.DsMeters
import mv.obitech.crundi.ui.ds.DsNavItem
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.panels.WidgetChipRow
import mv.obitech.crundi.ui.panels.WidgetChipValue
import mv.obitech.crundi.ui.panels.WidgetFaceChip
import mv.obitech.crundi.ui.panels.WidgetNativeFace
import mv.obitech.crundi.ui.panels.WidgetTopChip
import mv.obitech.crundi.ui.ds.DsPicSize
import mv.obitech.crundi.ui.ds.DsProjectPicture
import mv.obitech.crundi.ui.ds.DsRail
import mv.obitech.crundi.ui.ds.DsRailAdd
import mv.obitech.crundi.ui.ds.DsRailFootButton
import mv.obitech.crundi.ui.ds.DsRailItem
import mv.obitech.crundi.ui.ds.DsReconnect
import mv.obitech.crundi.ui.ds.DsReconnectLine
import mv.obitech.crundi.ui.ds.DsSheetGroup
import mv.obitech.crundi.ui.ds.DsSheetInfo
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTab
import mv.obitech.crundi.ui.ds.Pacing
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.ds.dsProjectLetters
import mv.obitech.crundi.ui.nav.Routes
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.WbPreset
import mv.obitech.crundi.ui.workbench.WbPresetIcon
import mv.obitech.crundi.voice.CruUnread
import mv.obitech.crundi.voice.CruDockColumn
import mv.obitech.crundi.voice.CruFloatFrame
import mv.obitech.crundi.voice.CruForm
import mv.obitech.crundi.voice.CruForms
import mv.obitech.crundi.voice.CruShell

/*
 * The shell (redesign phase 2, docs/build/redesign-2.md section 3): the frame round every screen, in the design
 * system's look, the same as the web's at the same width. A window under 641 dp is the phone (Q1): a 48 top bar,
 * the screen, and the bottom bar (Workbench, Kanban, Git, Inbox, More). 641 and wider is the desktop shell (Q22):
 * a 44 top bar over the project rail, the grouped tabs with More, and the screen. The workbench draws its own
 * open-panels strip on the phone (ui.workbench).
 *
 * Only the shell's own pieces sit in DsTheme; a screen keeps its theme until its phase (Q14). Nothing here reads
 * the clock or runs a loop at rest (rule 2): the meters are worked out at a usage sample's arrival, the reconnect
 * line moves only while reconnecting.
 */

/** The Crundi mark as a still picture (the drawable), for large places. The top bar draws [RobotHead]. */
@Composable
fun CrundiMark(modifier: Modifier = Modifier, size: Dp = DsDimens.IconXl) {
    Image(painterResource(R.drawable.ic_logo), contentDescription = "Crundi", modifier = modifier.size(size))
}

/** The whole little robot, still: over the page before the app, as the web's sign-in. The [CrundiWord] under it says the name. */
@Composable
fun CrundiRobot(size: Dp, modifier: Modifier = Modifier) {
    Image(painterResource(R.drawable.ic_robot), contentDescription = null, modifier = modifier.size(size))
}

/** The drawn wordmark, [height] high. */
@Composable
fun CrundiWord(height: Dp, modifier: Modifier = Modifier) {
    Image(painterResource(R.drawable.ic_word), contentDescription = "Crundi", modifier = modifier.height(height).aspectRatio(279f / 70f))
}

/** What the shell's controls do. Everything defaults to nothing (tests and previews). */
class ShellCallbacks(
    val onArea: (Area) -> Unit = {},
    /** A tab that is not an area's front page (Homepool, Workers: Settings pages on Android, Q9d). */
    val onRoute: (String) -> Unit = {},
    val onProject: (String) -> Unit = {},
    val onApprovals: () -> Unit = {},
    /** The usage meters: the meters sheet (phone) or dialog (tablet) with the history chart. */
    val onUsage: () -> Unit = {},
    /**
     * The mark: Cru (the full-screen VoiceActivity on a phone; on a tablet Cru's own form in the app, CruHost, and
     * closed again when it is open). Null when the server has no voice assistant: the mark is then a plain logo.
     */
    val onVoice: (() -> Unit)? = null,
    /** A widget chip (Q23): its panel, as the web's chip opens it. */
    val onChip: (String) -> Unit = {},
    val onAddProject: () -> Unit = {},
    val onAppSettings: () -> Unit = {},
    val onInbox: () -> Unit = {},
    val onPairAnother: () -> Unit = {},
    /** The jump list (Ctrl K, the top bar's search, More › Jump to…). */
    val onJump: () -> Unit = {},
    /** What's new, shown again (More). */
    val onWhatsNew: () -> Unit = {},
    /** The project menu's Icon…: the Icon… sheet for that project. */
    val onProjectIcon: (String) -> Unit = {},
    /** The project menu's Remove project…, once confirmed. */
    val onRemoveProject: (String) -> Unit = {},
    /** The projects in their new order, after a drag. */
    val onReorder: (List<String>) -> Unit = {},
    /** Goes up when a new order could not be saved: the lists drop the order they were dragged into and show the server's again. */
    val reorderReset: Int = 0,
    /** The tab bar's "+" (desktop shell): a pane kind, Share the width out again, a layout preset. */
    val onAdd: (PaneKind) -> Unit = {},
    val onFit: () -> Unit = {},
    val onPreset: (WbPreset) -> Unit = {},
    /** A worktree row's or menu's act (next-4.md E): open it, a new pane there, Files, Merge back, Remove, New worktree… */
    val onWorktree: (WorktreeAct) -> Unit = {},
)

/** A sheet or menu of the shell's own, open at the start (screenshot tests) or by a tap. */
enum class ShellSheet { Projects, ProjectMenu, Switcher, More, Connection }

/** Which project the project menu is about, and whether it came from the rail (it then offers "Open"). */
private data class MenuFor(val alias: String, val fromRail: Boolean)

/**
 * The frame round the app. [current] is the route's area and [route] the route itself (Homepool and Workers
 * are routes of their own); [showChrome] is false on a screen's inner pages, which draw their own bar.
 * Stateless apart from its sheets, so a screenshot test can draw it; [startSheet] opens one at the start.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ShellScaffold(
    data: ShellData,
    current: Area?,
    showChrome: Boolean,
    callbacks: ShellCallbacks,
    modifier: Modifier = Modifier,
    route: String? = current?.key,
    startSheet: ShellSheet? = null,
    startMenuFor: String? = null,
    /** Drawn over the content (the approvals list). */
    overlay: @Composable () -> Unit = {},
    /** Said over every tab, in a place of its own between the bars and the page (kid mode's card, "A backup is due"). */
    notices: @Composable () -> Unit = {},
    /** Cru in the app on a tablet (CruHost, O2): floating from the mark or docked at the right edge. */
    cru: CruShell? = null,
    content: @Composable () -> Unit,
) {
    val phone = dsPhone()
    var sheet by remember { mutableStateOf(startSheet) }
    var menuFor by remember { mutableStateOf(startMenuFor?.let { MenuFor(it, fromRail = false) }) }
    // Remove project's question: on the phone a sheet; on the desktop shell a menu under what opened it (the rail's square or Project ▾).
    var removing by remember { mutableStateOf<ProjectSummary?>(null) }
    var removingFromRail by remember { mutableStateOf(false) }
    val removeNow: (ProjectSummary) -> Unit = { p -> removing = null; callbacks.onRemoveProject(p.alias) }
    // The rail's names (Q3), two states as the web's (F239, F247): from 1024 wide, the choice remembered on this
    // device, the list in the rail's place; under 1024, a list over the workbench that is never saved, closes on a
    // tap outside, on Back and once a project is chosen, and closes whenever the width crosses 1024.
    val prefs = LocalContext.current.getSharedPreferences("shell", Context.MODE_PRIVATE)
    val namesInline = LocalConfiguration.current.screenWidthDp >= NAMES_INLINE_FROM
    var namesKept by remember { mutableStateOf(prefs.getBoolean("names", false)) }
    var namesOver by remember { mutableStateOf(false) }
    LaunchedEffect(namesInline) { namesOver = false }
    val toggleNames = {
        if (namesInline) { namesKept = !namesKept; prefs.edit().putBoolean("names", namesKept).apply() }
        else namesOver = !namesOver
    }
    BackHandler(enabled = sheet != null) { sheet = null }
    val paneFull = FullScreen.pane != null
    val chrome = showChrome && !paneFull
    val tab = ShellTabs.of(route) ?: current?.let { a -> ShellTabs.all.firstOrNull { it.area == a } }
    val openTab: (ShellTab) -> Unit = { t -> if (t.area != null) callbacks.onArea(t.area) else callbacks.onRoute(t.target) }
    val openMenu: (String, Boolean) -> Unit = { alias, fromRail -> menuFor = MenuFor(alias, fromRail); sheet = ShellSheet.ProjectMenu }
    // Cru's form on a tablet, asked again on every change (opened, the dock button, a rotation or a resize): the
    // rail's width counts, as the web counts its rail (build spec 1.1).
    val windowDp = LocalConfiguration.current.screenWidthDp
    val railDp = if (!chrome) 0 else if (namesKept && namesInline) DsDimens.RailExpanded.value.toInt() else DsDimens.Rail.value.toInt()
    val cruChoice = cru?.takeIf { !phone }?.let { CruForms.of(windowDp, it.state.dock, rail = railDp, cruW = it.state.width) }
    val cruOpen = cru?.state?.open == true && cruChoice != null
    val mark = MarkState(open = cruOpen, floating = cruOpen && cruChoice?.form == CruForm.Float)

    Box(modifier.fillMaxSize().background(DsColors.Bg0)) {
        if (phone) {
            Column(Modifier.fillMaxSize()) {
                if (chrome) DsTheme {
                    PhoneTopBar(data, callbacks, mark, onSwitcher = { sheet = ShellSheet.Projects }, onConnection = { sheet = ShellSheet.Connection })
                }
                notices()
                Box(Modifier.fillMaxWidth().weight(1f)) { content(); overlay() }
                // The bottom bar goes while the keyboard is up (the web's keyboard room rule) and in full screen.
                if (chrome && !WindowInsets.isImeVisible) DsTheme {
                    PhoneBottomBar(data, tab, route, openTab, callbacks, onMore = { sheet = ShellSheet.More })
                }
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                if (chrome) DsTheme {
                    DesktopTopBar(data, callbacks, mark, switcherOpen = sheet == ShellSheet.Switcher, onSwitcher = { sheet = ShellSheet.Switcher }, onConnection = { sheet = ShellSheet.Connection }, connectionOpen = sheet == ShellSheet.Connection, onCloseConnection = { sheet = null }) {
                        // The switcher's menu: every project as a choice, then the current one's Icon… and Remove, and Add project.
                        DsMenu(sheet == ShellSheet.Switcher, { sheet = null }, title = data.project?.name ?: "Projects", description = data.project?.let { projectMarksLine(it) }) {
                            SwitcherItems(data, callbacks, onClose = { sheet = null }, onRemove = { removingFromRail = false; removing = it })
                        }
                        removing?.takeIf { !removingFromRail }?.let { p -> RemoveProjectAsk(p, open = true, onCancel = { removing = null }, onRemove = { removeNow(p) }) }
                    }
                }
                Row(Modifier.fillMaxWidth().weight(1f)) {
                    if (chrome) DsTheme { ShellRail(data, callbacks, onMenu = { openMenu(it, true) }, menuFor = menuFor?.alias.takeIf { sheet == ShellSheet.ProjectMenu }, onCloseMenu = { sheet = null }, onRemove = { removingFromRail = true; removing = it }, asking = removing?.alias.takeIf { removingFromRail }, onCancelRemove = { removing = null }, onRemoveNow = removeNow, wide = namesKept && namesInline, toggle = toggleNames) }
                    Column(Modifier.weight(1f).fillMaxHeight()) {
                        if (chrome) DsTheme { ShellTabsBar(data, tab, openTab, callbacks) }
                        notices()
                        Box(Modifier.fillMaxWidth().weight(1f)) { content(); overlay() }
                    }
                    // Docked Cru: a column at the right edge, under the top bar, beside the workbench (D15).
                    if (cru != null && cruOpen && cruChoice?.form == CruForm.Dock) CruDockColumn(cru, cruChoice, windowDp, railDp)
                }
            }
        }

        // Floating Cru, from the mark, over the workbench.
        if (cru != null && cruOpen && cruChoice?.form == CruForm.Float) CruFloatFrame(cru, cruChoice)

        // Under 1024 the names list lies over the workbench, below the top bar.
        if (!phone && chrome && namesOver && !namesInline) DsTheme {
            BackHandler { namesOver = false }
            val catch = remember { MutableInteractionSource() }
            Box(Modifier.fillMaxSize().padding(top = DsDimens.TopBar).clickable(interactionSource = catch, indication = null, onClickLabel = "Hide project names") { namesOver = false })
            ExpandedNames(
                data, callbacks, onMenu = { openMenu(it, true) }, menuFor = menuFor?.alias.takeIf { sheet == ShellSheet.ProjectMenu }, onCloseMenu = { sheet = null },
                onRemove = { removingFromRail = true; removing = it }, asking = removing?.alias.takeIf { removingFromRail }, onCancelRemove = { removing = null }, onRemoveNow = removeNow,
                toggle = toggleNames, onProject = { namesOver = false; callbacks.onProject(it) },
                modifier = Modifier.padding(top = DsDimens.TopBar),
            )
        }

        // The phone's sheets (the desktop shell's menus are anchored where they open, above).
        if (phone) DsTheme {
            when (sheet) {
                ShellSheet.Projects -> ProjectsSheet(data, callbacks, onDismiss = { sheet = null }, onMenu = { openMenu(it, false) })
                ShellSheet.ProjectMenu -> menuFor?.let { m ->
                    data.projects.firstOrNull { it.alias == m.alias }?.let { p ->
                        DsBottomSheet(onDismiss = { sheet = null }, title = p.name) {
                            ProjectMenuRows(p, data, sheetRows = true, fromRail = false, callbacks = callbacks, onClose = { sheet = null }, onRemove = { removing = it })
                        }
                    }
                }
                ShellSheet.More -> MoreSheet(data, openTab, callbacks, onDismiss = { sheet = null }, onConnection = { sheet = ShellSheet.Connection })
                ShellSheet.Connection -> ConnectionSheet(data, onDismiss = { sheet = null })
                else -> Unit
            }
        }
        if (phone) removing?.let { p -> DsTheme { RemoveProjectSheet(p, onCancel = { removing = null }, onRemove = { removeNow(p) }) } }
    }
}

// ─── Top bars ───

/**
 * The phone's top bar (3.8), 48: the mark, "crundi /" (from 380 wide), Project ▾ (the project sheet), the two
 * meters stacked, Things waiting on you (while any), and the connection dot without its word. The reconnect
 * line at its foot.
 */
@Composable
private fun PhoneTopBar(data: ShellData, callbacks: ShellCallbacks, mark: MarkState, onSwitcher: () -> Unit, onConnection: () -> Unit) {
    val access = rememberAccessMeter(data.access)
    val width = LocalConfiguration.current.screenWidthDp
    Box(Modifier.fillMaxWidth().height(DsDimens.TopBarPhone).background(DsColors.Bg0).hairlineBelow()) {
        Row(Modifier.fillMaxSize().padding(end = DsDimens.S1), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(DsDimens.TopBarPhone), contentAlignment = Alignment.Center) { ShellMark(callbacks.onVoice, mark) }
            if (phoneWordmark(width, data.currentProject != null && data.currentWorktree != null)) Wordmark()
            // The name takes all the room the bar leaves and truncates last (P10).
            Box(Modifier.weight(1f)) { ProjectSwitcher(data, onSwitcher, phone = true, onInbox = callbacks.onInbox) }
            // The phone's stacked pair: short labels, no word or reset (3.8).
            Meters(data, access, callbacks.onUsage, compact = true, word = false, short = true, staleWords = false)
            if (data.approvals > 0 && !data.confined) DsIconButton("shield", "Things waiting on you", callbacks.onApprovals, count = data.approvals)
            DsConnection(connState(data.connection), onConnection, word = false)
        }
        ShellReconnect(data.connection, Modifier.align(Alignment.BottomStart))
    }
}

/**
 * The desktop shell's top bar (3.1), 44: the mark over the rail, "crundi / Project ▾", the jump search (from
 * 1180 wide), the widget chips, Telegram offline, Things waiting on you, the meters and the connection after a
 * hairline. Only the search goes by the window's width (under 1180). Everything else stays while it fits, and
 * when the row does not fit beside the name's least it folds by fit, in one order for both clients (F243, F246):
 * (a) the chips into "Widgets n", (b) the meters' pace word and reset ("last known" stays in words), (c) the
 * phone's stacked pair ("last known" still in words after it), (d) the connection's word, (e) the Telegram pill
 * (its menu still says it), and last of all (f) a stale sample's "last known" into the dot (F330). The name
 * keeps its least with its chevron; nothing is placed past the window's edge or over the name.
 */
@Composable
private fun DesktopTopBar(
    data: ShellData,
    callbacks: ShellCallbacks,
    mark: MarkState,
    switcherOpen: Boolean,
    onSwitcher: () -> Unit,
    onConnection: () -> Unit,
    connectionOpen: Boolean,
    onCloseConnection: () -> Unit,
    switcherMenu: @Composable () -> Unit,
) {
    val width = LocalConfiguration.current.screenWidthDp
    // Each live chip's face width as its widget last said (dp; 0: no face), kept for the measuring passes.
    val faces = remember { mutableStateMapOf<String, Int>() }
    // Read once here, not in each of the measuring passes.
    val access = rememberAccessMeter(data.access)
    Box(Modifier.fillMaxWidth().height(DsDimens.TopBar).background(DsColors.Bg0).hairlineBelow()) {
        // The right side folds by fit only, the one rule both clients follow (F243, F246; the web's shlTopFit):
        // every chip, the pace word and reset, the full labels and the connection's word stay while they fit. Only
        // the search goes by the window's width (under 1180).
        SubcomposeLayout(Modifier.fillMaxSize().padding(end = DsDimens.S2)) { c ->
            val gap = DsDimens.S2.roundToPx()
            val loose = Constraints(maxHeight = c.maxHeight)
            val left = subcompose("left") {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Box(Modifier.width(DsDimens.Rail), contentAlignment = Alignment.Center) { ShellMark(callbacks.onVoice, mark) }
                    Wordmark()
                }
            }.first().measure(loose)
            // The connection is measured both ways (with its word, the dot alone) by plain probes, and composed for
            // real once, with its menu, in the form chosen (F183).
            val connWord = subcompose("conn-word") { ConnEnd(data, word = true) }.first().measure(loose).width
            val connDot = subcompose("conn-dot") { ConnEnd(data, word = false) }.first().measure(loose).width
            val nameM = subcompose("name") {
                Box {
                    ProjectSwitcher(data, onSwitcher, open = switcherOpen, phone = false, onInbox = callbacks.onInbox)
                    switcherMenu()
                }
            }.first()
            val nameWant = nameM.maxIntrinsicWidth(c.maxHeight)
            val keep = minOf(nameWant, NAME_KEEP.roundToPx())
            // All of it while it fits; when it does not fit beside the name's least, it folds in one order, only as
            // far as needed (F243, the Director's rule): (a) every widget chip into "Widgets n", (b) the meters' pace
            // word and reset ("last known" stays in words), (c) the phone's stacked pair ("last known" still in words
            // after it), (d) the connection's word (the dot stays), (e) the Telegram pill, and only then (f) "last
            // known" into the stale dot. Nothing is ever placed past the window's edge.
            val all = data.chips.size
            val forms = listOf(
                TopRest(all, true, stacked = false, connWord = true),
                TopRest(0, true, stacked = false, connWord = true),
                TopRest(0, false, stacked = false, connWord = true),
                TopRest(0, false, stacked = true, connWord = true),
                TopRest(0, false, stacked = true, connWord = false),
                // Past the rule's last step only with the Telegram pill up: the pill goes (the connection's menu says it).
                TopRest(0, false, stacked = true, connWord = false, telegram = false),
                // Last of all, only when even that does not fit, a stale sample's "last known" gives way to the dot (F330).
                TopRest(0, false, stacked = true, connWord = false, telegram = false, staleWords = false),
            ).distinct()
            // The forms are measured with each live chip's face as a place of its last width; only the form chosen
            // is composed with the faces' frames (one per shown chip; a folded chip has none, D13).
            val restRow: @Composable (TopRest, Boolean) -> Unit = { f, live ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    if (data.chips.isNotEmpty()) Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
                        for (ch in data.chips.take(f.chips)) TopChip(ch, data.currentProject.orEmpty(), live, faces) { callbacks.onChip(ch.id) }
                    }
                    if (data.chips.size > f.chips) ChipFold(data.chips, data.chips.size - f.chips, data.currentProject.orEmpty(), callbacks.onChip)
                    if (f.telegram) data.telegram?.takeIf { it.configured && !it.connected }?.let { TelegramPill() }
                    if (data.approvals > 0 && !data.confined) DsIconButton("shield", "Things waiting on you", callbacks.onApprovals, count = data.approvals)
                    Meters(data, access, callbacks.onUsage, compact = f.stacked, word = f.word, short = false, staleWords = f.staleWords)
                }
            }
            var form = forms.last()
            for ((i, f) in forms.withIndex()) {
                val p = subcompose("rest-$i") { restRow(f, false) }.first().measure(loose)
                form = f
                val connW = if (f.connWord) connWord else connDot
                if (c.maxWidth - left.width - p.width - connW - 3 * gap >= keep) break
            }
            val chosen = form
            val rest = subcompose("rest") { restRow(chosen, true) }.first().measure(loose)
            val conn = subcompose("conn") {
                Box {
                    ConnEnd(data, word = chosen.connWord, onClick = onConnection, open = connectionOpen)
                    DsMenu(connectionOpen, onCloseConnection, title = "Connection", description = listOfNotNull(connWords(data), telegramLine(data)).joinToString("\n"), alignEnd = true) {}
                }
            }.first().measure(loose)
            val restP = rest
            val rightW = restP.width + gap + conn.width
            val room = (c.maxWidth - left.width - rightW - 2 * gap).coerceAtLeast(0)
            // From 1180 the jump search sits after the name (the web's .shl-search: 160 to 320, S4 before it). It
            // shows while the name keeps its least (picture, a few letters, the caret) beside it.
            val searchGap = DsDimens.S4.roundToPx()
            val searchNeed = SEARCH_MIN.roundToPx() + searchGap
            val withSearch = width >= SEARCH_FROM && room >= keep + searchNeed
            // The name takes the room left and truncates, never below its least (the web's .shl-proj__n min-width).
            // Past the last fold (only a very full bar at 641) the name gives up its least rather than lie under the right side.
            val nameW = maxOf(minOf(keep, room), if (withSearch) minOf(nameWant, room - searchNeed) else minOf(nameWant, room))
            val name = nameM.measure(Constraints(maxWidth = nameW, maxHeight = c.maxHeight))
            val searchW = if (withSearch) minOf(SEARCH_MAX.roundToPx(), room - name.width - searchGap) else 0
            val jump = if (withSearch) subcompose("search") { JumpSearch(callbacks.onJump, Modifier) }.first()
                .measure(Constraints.fixed(searchW, c.maxHeight).copy(minHeight = 0)) else null
            layout(c.maxWidth, c.maxHeight) {
                fun cy(h: Int) = (c.maxHeight - h) / 2
                left.place(0, cy(left.height))
                name.place(left.width + gap, cy(name.height))
                jump?.place(left.width + gap + name.width + searchGap, cy(jump.height))
                // The connection at the bar's end; the rest just before it.
                conn.place(c.maxWidth - conn.width, cy(conn.height))
                restP.place(c.maxWidth - conn.width - gap - restP.width, cy(restP.height))
            }
        }
        ShellReconnect(data.connection, Modifier.align(Alignment.BottomStart))
    }
}

/** The phone's "crundi /": from [WORDMARK_FROM] wide, and not while a worktree is open (it goes before the branch is cut). */
internal fun phoneWordmark(widthDp: Int, worktreeOpen: Boolean): Boolean = widthDp >= WORDMARK_FROM && !worktreeOpen

/** "crundi" in 13 / 500, then "/" in --t3. Its server is said in the connection sheet. */
@Composable
private fun Wordmark() {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
        Text("crundi", style = DsType.Label, maxLines = 1, softWrap = false)
        Text("/", style = DsType.Label.copy(color = DsColors.T3), maxLines = 1, softWrap = false)
    }
}

/** Cru seen from the mark: open in the app (a tablet's floating or docked form), and floating. */
@androidx.compose.runtime.Immutable
data class MarkState(val open: Boolean = false, val floating: Boolean = false) {
    companion object {
        /** The mark's words, the web's aria-label (shlMarkLabel, UAT F57): "Talk to Cru, 2 unheard", or "Talk to Cru". */
        fun label(unread: Int): String = if (unread > 0) "Talk to Cru, $unread unheard" else "Talk to Cru"
    }
}

/**
 * The mark (Brand and Cru; build spec 3.1): the still Crundi head, 26 in a 36 target, opening Cru, and closing
 * it when it is open. A 6 sky dot at its top right, ringed in --bg0, while Cru has something unheard; the count
 * is in its label ("Talk to Cru, 2 unheard"). Open, it stands on --bg3; floating adds a 1 --cru-listen ring. With no
 * voice assistant on the server it is the logo alone. Still at rest: no blink loop (section 5).
 */
@Composable
private fun ShellMark(onVoice: (() -> Unit)?, state: MarkState = MarkState()) {
    val unread by CruUnread.count.collectAsState()
    val label = MarkState.label(unread)
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    Box(
        Modifier
            .size(MARK_TARGET)
            .background(if (pressed || state.open) DsColors.Pressed else Color.Transparent, DsDimens.ShapeCtl)
            .then(if (state.floating) Modifier.border(DsDimens.Hairline, DsColors.CruListen, DsDimens.ShapeCtl) else Modifier)
            .then(
                if (onVoice != null) Modifier.clickable(interactionSource = src, indication = null, role = Role.Button, onClickLabel = label, onClick = onVoice)
                    // Open (floating or docked) is said as the mark's state, as its --bg3 and ring show it.
                    .semantics { contentDescription = label; if (state.open) stateDescription = if (state.floating) "Cru open, floating" else "Cru open" }
                else Modifier.semantics { contentDescription = "Crundi" },
            ),
        contentAlignment = Alignment.Center,
    ) {
        RobotHead(size = MARK_HEAD)
        if (unread > 0 && onVoice != null) Box(
            Modifier.align(Alignment.TopEnd).offset(x = -DsDimens.S1, y = DsDimens.S1)
                .size(DsDimens.Dot + DsDimens.S05 * 2).background(DsColors.Bg0, CircleShape).padding(DsDimens.S05)
                .background(DsColors.CruListen, CircleShape),
        )
        if (focused) Box(Modifier.matchParentSizeRing())
    }
}

private fun Modifier.matchParentSizeRing(): Modifier = this.fillMaxSize().drawBehind {
    drawRoundRect(DsColors.Accent, style = Stroke(DsDimens.FocusWidth.toPx()), cornerRadius = CornerRadius(DsDimens.RCtl.toPx()))
}

/**
 * Project ▾: the picture at 16, the name (truncating, never under 36, P10) and a chevron. A new inbox message
 * puts its first line in the name's place for 3.5 s, once (no pulse, no loop), and a tap then opens the
 * Inbox (3.1, Q9a; as the web's).
 */
@Composable
private fun ProjectSwitcher(data: ShellData, onClick: () -> Unit, modifier: Modifier = Modifier, open: Boolean = false, phone: Boolean, onInbox: () -> Unit = {}) {
    var lastUnread by remember { mutableStateOf(data.inboxUnread) }
    var flashAt by remember { mutableLongStateOf(0L) }
    LaunchedEffect(data.inboxUnread) {
        if (data.hasInbox && data.inboxUnread > lastUnread) flashAt = System.nanoTime()
        lastUnread = data.inboxUnread
    }
    var flashing by remember { mutableStateOf(false) }
    LaunchedEffect(flashAt) {
        if (flashAt == 0L) return@LaunchedEffect
        flashing = true
        delay(FLASH_MS)
        flashing = false
    }
    if (flashing) { NewMessageFlash(onInbox = onInbox, line = data.inboxLatest); return }
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val p = data.project
    // A worktree open: its name (the branch) in the project's place, by the project's picture, as the PC's (next-4.md E).
    // Its list is read while the bar shows it; until then, the project's name.
    val wtOpen = p != null && data.currentWorktree != null
    WorktreesShown(p?.alias.orEmpty(), wtOpen)
    val wts = worktreesView()
    val branch = if (wtOpen) data.currentWorktree?.let { wts.find(it)?.name } else null
    val label = if (phone) "Projects" else if (branch != null && p != null) "${p.name}'s worktree $branch: switch project" else "Switch project"
    Row(
        modifier
            .heightIn(min = DsDimens.HSm)
            .background(if (pressed || open) DsColors.Pressed else Color.Transparent, DsDimens.ShapeCtl)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClickLabel = label, onClick = onClick)
            .padding(horizontal = DsDimens.S1 + DsDimens.S05),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05),
    ) {
        if (p != null) DsProjectPicture(p.icon, dsProjectLetters(p.name), DsPicSize.S16)
        if (branch != null && p != null) {
            // `Project / branch` (the branch in mono, t2): the branch has the larger share, so the project's name gives
            // way first; on the phone the name goes, the picture stays.
            if (!phone) {
                Text(p.name, style = DsType.Label.copy(color = DsColors.T1), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                Text("/", style = DsType.Label.copy(color = DsColors.T3), maxLines = 1)
            }
            Text(branch, style = DsType.Label.copy(fontFamily = DsType.Mono, color = DsColors.T2), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(2f, fill = false).widthIn(min = NAME_MIN))
        } else Text(
            p?.name ?: "No project",
            style = DsType.Label.copy(color = if (p == null) DsColors.T2 else DsColors.T1),
            maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false).widthIn(min = NAME_MIN),
        )
        DsIcon("chevron-down", Modifier.testTag("shl-proj-chevron"), size = DsDimens.IconBtn, tint = DsColors.T3)
    }
}

/** The jump search (desktop, from 1180): a 28 field-like button, `search`, the hint, and "Ctrl K". */
@Composable
private fun JumpSearch(onJump: () -> Unit, modifier: Modifier) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    Row(
        modifier
            .heightIn(min = DsDimens.HSm)
            .background(if (pressed) DsColors.Pressed else DsColors.Bg1, DsDimens.ShapeCtl)
            .border1()
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClickLabel = "Jump to", onClick = onJump)
            .padding(horizontal = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon("search", size = DsDimens.IconBtn, tint = DsColors.T3)
        Text("Jump to a panel, card or chat", style = DsType.Meta, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        DsKeycap("Ctrl K")
    }
}

private fun Modifier.border1(): Modifier = this.then(Modifier.drawBehind {
    val w = DsDimens.Hairline.toPx()
    drawRoundRect(DsColors.Line, topLeft = Offset(w / 2, w / 2), size = Size(size.width - w, size.height - w), cornerRadius = CornerRadius(DsDimens.RCtl.toPx()), style = Stroke(w))
})

/** A form of the desktop top bar's right side: how many chips show, the meters' word, the stacked pair, the connection's word, the Telegram pill. */
private data class TopRest(val chips: Int, val word: Boolean, val stacked: Boolean, val connWord: Boolean, val telegram: Boolean = true, val staleWords: Boolean = true)

/** The bar's end: a hairline, then the connection's dot and (when [word]) its word. */
@Composable
private fun ConnEnd(data: ShellData, word: Boolean, onClick: () -> Unit = {}, open: Boolean = false) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Box(Modifier.width(DsDimens.Hairline).height(DsDimens.S5).background(DsColors.Line))
        DsConnection(connState(data.connection), onClick, word = word, open = open)
    }
}

/**
 * A widget chip in the top bar (Q23; phase 6's wf-chip, WidgetTopChip): a hairline round it, its dot when the
 * widget names a tone, the chip's label in --t3, its value in mono --t1, "approve" while the widget waits for the
 * person; at most 260 wide. A tap opens its widget.
 */
@Composable
private fun TopChip(c: ShellChip, project: String, live: Boolean, faces: MutableMap<String, Int>, onClick: () -> Unit) {
    // A widget with its own face draws it (O7, a tablet as the desktop); one waiting for approval is always labelled.
    if (c.live && !c.approve) WidgetFaceChip(project, c.id, c.title, c.label, c.value, onClick, faces[c.id], { faces[c.id] = it }, tone = c.tone, live = live)
    else WidgetTopChip(c.title, c.label, c.value, onClick, tone = c.tone, approve = c.approve)
}

/** The chips the top bar has no room for, folded into one (Q23, .shl-chipfold): an idle dot, "Widgets", how many; it opens a menu of them. */
@Composable
private fun ChipFold(chips: List<ShellChip>, folded: Int, project: String, onChip: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    Box {
        Row(
            Modifier.heightIn(min = DsDimens.HSm).background(if (open) DsColors.Bg3 else if (pressed) DsColors.Bg2 else Color.Transparent, DsDimens.ShapeCtl).border1()
                .clickable(interactionSource = src, indication = null, role = Role.Button, onClickLabel = "Widgets", onClick = { open = true })
                .padding(horizontal = DsDimens.S3),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05),
        ) {
            // A dot only when it says something: a folded widget waits for approval (F15).
            if (chips.drop(chips.size - folded).any { it.approve }) DsStatusDot(DsDotKind.Warn, label = "Waiting for your approval")
            Text("Widgets", style = DsType.Meta, maxLines = 1, softWrap = false)
            Text(folded.toString(), style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T1), maxLines = 1, softWrap = false)
        }
        // Each row: the grid icon, the widget's title, its labelled value and "approve" at the end (3.4). No title:
        // the chip says "Widgets" already.
        DsMenu(open, { open = false }, alignEnd = true) {
            val style = DsType.Meta.copy(lineHeight = DsType.Label.lineHeight)
            for (c in chips) DsMenuItem(
                c.title, { open = false; onChip(c.id) }, tick = false, icon = "grid",
                // A native widget's face (as the web's fold menu, F194); else the labelled value.
                trailing = when {
                    c.native && !c.approve -> ({ WidgetNativeFace(project, c.id, c.title, c.label, c.value, style) })
                    c.value.isEmpty() && !c.approve -> null
                    else -> ({ WidgetChipValue(c.title, c.label, c.value, c.approve, style) })
                },
            )
        }
    }
}

/** "Telegram offline" (Q8): a --warn pill, only while a bot is set up and not connected. */
@Composable
private fun TelegramPill() {
    Box(
        Modifier.heightIn(min = DsDimens.HPill).background(DsColors.WarnDim, DsDimens.ShapePill).padding(horizontal = DsDimens.PillPadH)
            .semantics { contentDescription = "Telegram offline" },
        contentAlignment = Alignment.Center,
    ) { Text("Telegram offline", style = DsType.Pill.copy(color = DsColors.Warn), maxLines = 1, softWrap = false) }
}

/** The two meters, worked out at the sample's arrival (rule 2), with the top bar's folds; a collaborator's own [access] instead, or nothing. */
@Composable
private fun Meters(data: ShellData, access: AccessMeterState?, onUsage: () -> Unit, compact: Boolean, word: Boolean, short: Boolean, staleWords: Boolean) {
    // The account's usage is not a collaborator's to see.
    if (data.collaborator) { if (access != null) AccessMeter(access, compact, word); return }
    val u = data.usage
    val (five, week) = meterData(u)
    DsMeters(
        five, week, onUsage,
        compact = compact,
        short = short,
        word = word,
        reset = word,
        weekRemaining = u?.let { Pacing.remaining(it.weekResetsAt, it.arrivedAt) }.orEmpty(),
        stale = u?.stale == true,
        staleWords = staleWords,
        reason = if (u == null) "no usage has come from the server yet" else null,
    )
}

/** The two meters' data from the glance: a window the server did not send is null (drawn empty, "unknown"). */
fun meterData(u: UsageGlance?): Pair<DsMeterData?, DsMeterData?> {
    if (u == null) return null to null
    val five = if (u.hasFiveHour) DsMeterData(DsMeterKind.FiveHours, Pacing.pace(u.fiveHourUsed * 100.0, u.fiveHourResetsAt, Pacing.FIVE_HOURS_MS, u.arrivedAt)) else null
    val week = if (u.hasWeek) DsMeterData(DsMeterKind.Week, Pacing.pace(u.weekUsed * 100.0, u.weekResetsAt, Pacing.WEEK_MS, u.arrivedAt)) else null
    return five to week
}

private fun connState(c: Connection): DsConnState = when (c) {
    Connection.Connected -> DsConnState.Connected
    Connection.Reconnecting -> DsConnState.Reconnecting
    Connection.Offline, Connection.Disconnected -> DsConnState.Offline
}

/** "Connected to dev.faruhaan.com", or how it is not (the web's shlConnRows). */
internal fun connWords(data: ShellData): String = when (data.connection) {
    Connection.Connected -> "Connected to " + data.serverHost
    Connection.Reconnecting -> "Reconnecting to " + data.serverHost
    else -> "Not connected to " + data.serverHost
}

/** "Telegram: @bot" (its name, or "bot") or "Telegram: offline", only while a bot is set up (Q8, the web's shlConnRows). */
internal fun telegramLine(data: ShellData): String? = data.telegram?.takeIf { it.configured }?.let { t ->
    if (t.connected) "Telegram: @" + t.username.ifEmpty { "bot" } else "Telegram: offline"
}

/** The connection sheet (phone), "Connection": the same two lines as the desktop's popover, as lines to read, not rows to press. */
@Composable
private fun ConnectionSheet(data: ShellData, onDismiss: () -> Unit) {
    DsBottomSheet(onDismiss = onDismiss, title = "Connection") {
        DsSheetInfo(connWords(data))
        telegramLine(data)?.let { DsSheetInfo(it) }
    }
}

/**
 * The reconnect line (3.11) at the top bar's foot, with today's words and timings: nothing for the first 1.2 s
 * of a drop (a blip shows nothing), then "Reconnecting" sweeping, "Still trying. Crundi may be restarting, or the
 * network may be down." 9 s later, still red "This device is offline." when the phone has no network, and once
 * back "Connected again." in green for 1.7 s, then nothing.
 */
@Composable
private fun ShellReconnect(connection: Connection, modifier: Modifier) {
    var shown by remember { mutableStateOf<DsReconnect>(DsReconnect.Hidden) }
    var words by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(connection) {
        if (connection == Connection.Connected) {
            if (shown != DsReconnect.Hidden) {
                shown = DsReconnect.Back; words = "Connected again."
                delay(BACK_MS)
                shown = DsReconnect.Hidden; words = null
            }
        } else {
            if (shown == DsReconnect.Hidden || shown == DsReconnect.Back) delay(SHOW_AFTER_MS)
            if (connection == Connection.Offline) { shown = DsReconnect.Off; words = "This device is offline." }
            else {
                shown = DsReconnect.Busy; words = "Reconnecting"
                delay(SLOW_AFTER_MS)
                words = "Still trying. Crundi may be restarting, or the network may be down."
            }
        }
    }
    DsReconnectLine(shown, modifier, words)
}

// ─── Project rail and its expanded list (desktop shell) ───

/**
 * The rail (3.3): a square per project in the person's order (picture or letters, the status dot by Q4), the
 * add square, and at the foot App settings, the names toggle and Inbox with its count. Long press opens the
 * project menu. The names toggle widens it to the 240 list (Q3), remembered on this device; the list's rows
 * carry the marks and a grip to drag them into a new order.
 */
@Composable
private fun ShellRail(
    data: ShellData,
    callbacks: ShellCallbacks,
    onMenu: (String) -> Unit,
    menuFor: String?,
    onCloseMenu: () -> Unit,
    onRemove: (ProjectSummary) -> Unit,
    asking: String? = null,
    onCancelRemove: () -> Unit = {},
    onRemoveNow: (ProjectSummary) -> Unit = {},
    /** The names list in the rail's place (from 1024; under it the list overlays the workbench, drawn by the scaffold). */
    wide: Boolean = false,
    toggle: () -> Unit = {},
) {
    if (wide) {
        ExpandedNames(data, callbacks, onMenu, menuFor, onCloseMenu, onRemove, asking, onCancelRemove, onRemoveNow, toggle, onProject = callbacks.onProject)
        return
    }
    DsRail(foot = {
        DsRailFootButton("settings", "App settings", callbacks.onAppSettings)
        DsRailFootButton("chevrons-left", "Show project names", toggle, iconModifier = Modifier.rotate(180f))
        if (data.hasInbox) DsRailFootButton("mail", "Inbox", callbacks.onInbox, count = data.inboxUnread)
    }) {
        // Hold a square and move to drag it into a new order (3.3): it follows the finger and a 2 --t1 line shows
        // where it will land; let go to put it there. A hold without moving opens its menu, as before.
        // One order for the rail's life (a gesture under way keeps reading this same state), set from the
        // server's list whenever it changes, or a new order could not be saved, while nothing is held (F178).
        var order by remember { mutableStateOf(data.projects) }
        var held by remember { mutableStateOf<String?>(null) }
        val serverOrder by rememberUpdatedState(data.projects)
        LaunchedEffect(data.projects, callbacks.reorderReset) { if (held == null) order = data.projects }
        var moving by remember { mutableStateOf(false) }
        var dy by remember { mutableFloatStateOf(0f) }
        val density = LocalDensity.current
        val pitch = with(density) { (DsDimens.RailItem + DsDimens.RailGap).toPx() }
        val from = order.indexOfFirst { it.alias == held }
        val to = if (moving && from >= 0) railDropAt(from, dy, pitch, order.size) else -1
        for ((i, p) in order.withIndex()) Box(
            Modifier
                .zIndex(if (p.alias == held) 1f else 0f)
                .graphicsLayer { translationY = if (moving && p.alias == held) dy else 0f; shadowElevation = if (moving && p.alias == held) 8f else 0f }
                .drawBehind {
                    // The drop line, in the gap on the side the square will land.
                    if (to >= 0 && to != from && i == to) {
                        val gap = DsDimens.RailGap.toPx()
                        val y = if (to < from) -gap / 2 else size.height + gap / 2
                        val inset = DsDimens.S2.toPx()
                        drawLine(DsColors.T1, Offset(inset, y), Offset(size.width - inset, y), DsDimens.DropLine.toPx())
                    }
                }
                .holdToDrag(
                    p.alias,
                    onHold = { held = p.alias; moving = false; dy = 0f },
                    onMove = { d -> moving = true; dy += d },
                    onDrop = {
                        val i0 = order.indexOfFirst { it.alias == held }
                        if (!moving) { held = null; onMenu(p.alias) }
                        else {
                            val j = if (i0 >= 0) railDropAt(i0, dy, pitch, order.size) else i0
                            if (i0 >= 0 && j != i0) {
                                order = order.toMutableList().apply { add(j, removeAt(i0)) }
                                callbacks.onReorder(order.map { it.alias })
                            }
                            held = null; moving = false; dy = 0f
                        }
                    },
                    onCancel = { held = null; moving = false; dy = 0f; order = serverOrder },
                )
                .semantics { onLongClick(label = "Project menu") { onMenu(p.alias); true } },
        ) {
            DsRailItem(
                dsProjectLetters(p.name), projectSentence(p), p.alias == data.currentProject,
                onClick = { callbacks.onProject(p.alias) },
                icon = p.icon, dot = projectDot(p),
            )
            ProjectMenu(p, data, menuFor == p.alias, fromRail = true, callbacks, onCloseMenu, onRemove)
            RemoveProjectAsk(p, asking == p.alias, onCancelRemove) { onRemoveNow(p) }
        }
        // Adding a project is the owner's; the server refuses a collaborator.
        if (!data.confined) DsRailAdd(callbacks.onAddProject)
    }
}

/**
 * The rail widened to its names (Q3): the 240 list with the marks and the grips, then the foot (Add project,
 * App settings, Hide project names, Inbox). In the rail's place from 1024 wide; under it, over the workbench.
 */
@Composable
private fun ExpandedNames(
    data: ShellData,
    callbacks: ShellCallbacks,
    onMenu: (String) -> Unit,
    menuFor: String?,
    onCloseMenu: () -> Unit,
    onRemove: (ProjectSummary) -> Unit,
    asking: String?,
    onCancelRemove: () -> Unit,
    onRemoveNow: (ProjectSummary) -> Unit,
    toggle: () -> Unit,
    onProject: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier.width(DsDimens.RailExpanded).fillMaxHeight().background(DsColors.Bg1).hairlineRight().padding(vertical = DsDimens.RailPadV)) {
        val wts = worktreesView()
        val store = LocalWorktrees.current
        ReorderList(data.projects, rowHeight = DsDimens.RailRow, onReorder = callbacks.onReorder, reset = callbacks.reorderReset, modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S2)) { p, grip ->
            val hasWt = data.hasWorktrees && p.worktrees > 0
            val wtOpen = hasWt && p.alias in wts.open
            Column {
                Box {
                    // A worktree open: its project is lit while its row is not on show.
                    ProjectRow(p, p.alias == data.currentProject && (data.currentWorktree == null || !wtOpen), small = true, grip = grip, onClick = { onProject(p.alias) }, onLongClick = { onMenu(p.alias) },
                        trailing = if (hasWt) ({ WorktreeArrow(p, wtOpen) { store?.toggle(p.alias) } }) else null)
                    ProjectMenu(p, data, menuFor == p.alias, fromRail = true, callbacks, onCloseMenu, onRemove)
                    RemoveProjectAsk(p, asking == p.alias, onCancelRemove) { onRemoveNow(p) }
                }
                if (wtOpen) WorktreeRowsUnder(p, wts, data.currentWorktree, data.folderDots, small = true, indent = DsDimens.S2 + DsDimens.S6 + DsDimens.S2, onAct = callbacks.onWorktree)
            }
        }
        Row(Modifier.padding(start = DsDimens.S2, top = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            if (!data.confined) DsRailAdd(callbacks.onAddProject)
            DsRailFootButton("settings", "App settings", callbacks.onAppSettings)
            DsRailFootButton("chevrons-left", "Hide project names", toggle)
            if (data.hasInbox) DsRailFootButton("mail", "Inbox", callbacks.onInbox, count = data.inboxUnread)
        }
    }
}

/** Where a square dragged [dy] from place [from] lands, among [size], at [pitch] apart: to the nearest place. */
internal fun railDropAt(from: Int, dy: Float, pitch: Float, size: Int): Int =
    if (size <= 0 || pitch <= 0f) from else (from + (dy / pitch).roundToInt()).coerceIn(0, size - 1)

/**
 * Hold, then move: a drag that starts only after a long press. A tap, or a move past the slop before the
 * hold, is left to what is underneath (the square's tap, the rail's scroll). Once held, every move is this
 * gesture's: [onMove] gets each step past the slop, and [onDrop] is called on letting go (with no move, it is
 * the hold alone). Nothing runs between gestures.
 */
private fun Modifier.holdToDrag(key: Any, onHold: () -> Unit, onMove: (Float) -> Unit, onDrop: () -> Unit, onCancel: () -> Unit): Modifier = composed {
    // The gesture is keyed on the row alone and runs on; it calls what the last composition gave it (F178).
    val hold by rememberUpdatedState(onHold)
    val move by rememberUpdatedState(onMove)
    val drop by rememberUpdatedState(onDrop)
    val cancel by rememberUpdatedState(onCancel)
    holdToDragOn(key, { hold() }, { move(it) }, { drop() }, { cancel() })
}

private fun Modifier.holdToDragOn(key: Any, onHold: () -> Unit, onMove: (Float) -> Unit, onDrop: () -> Unit, onCancel: () -> Unit): Modifier = pointerInput(key) {
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        val slop = viewConfiguration.touchSlop
        var early = false
        // Each pass waits for the finger's next event (no clock): until it lifts, moves away, or the hold is reached.
        val waited = withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) {
            while (!early) {
                val c = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id }
                if (c == null || !c.pressed || (c.position - down.position).getDistance() > slop) early = true
            }
        }
        if (early || waited != null) return@awaitEachGesture
        onHold()
        var total = 0f
        var moving = false
        var over = false
        while (!over) {
            val c = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id }
            if (c == null) { onCancel(); over = true; continue }
            val step = c.positionChange().y
            c.consume()
            if (!c.pressed) { onDrop(); over = true; continue }
            total += step
            if (!moving && kotlin.math.abs(total) > slop) { moving = true; onMove(total) }
            else if (moving && step != 0f) onMove(step)
        }
    }
}

/** The project menu (3.3) as a floating menu, anchored where it was opened. */
@Composable
private fun ProjectMenu(p: ProjectSummary, data: ShellData, open: Boolean, fromRail: Boolean, callbacks: ShellCallbacks, onClose: () -> Unit, onRemove: (ProjectSummary) -> Unit) {
    DsMenu(open, onClose, title = p.name, description = projectMarksLine(p)) {
        ProjectMenuRows(p, data, sheetRows = false, fromRail = fromRail, callbacks = callbacks, onClose = onClose, onRemove = onRemove)
    }
}

/**
 * The project menu's items: Open (from the rail), Icon… (unavailable with the reason on a server without your
 * own icons), Remove project… (multi mode and a registered project, as the web's canRemove). As a menu on the
 * desktop shell, as sheet rows on the phone.
 */
@Composable
internal fun ProjectMenuRows(p: ProjectSummary, data: ShellData, sheetRows: Boolean, fromRail: Boolean, callbacks: ShellCallbacks, onClose: () -> Unit, onRemove: (ProjectSummary) -> Unit) {
    // Icon… only once the server's capabilities are known (F182, both clients): until then it waits, saying so.
    val icon = iconSupport(data)
    val iconOk = icon == IconSupport.Yes
    val iconWhy = when (icon) { IconSupport.Yes -> null; IconSupport.Checking -> ICON_CHECKING; IconSupport.No -> ICON_UNSUPPORTED }
    val canRemove = data.multiProject && p.registered
    // New worktree… where the server has worktrees, the owner's (next-4.md E).
    val newWt = data.hasWorktrees
    if (sheetRows) {
        if (newWt) DsSheetRow("git-branch", "New worktree…", { onClose(); callbacks.onWorktree(WorktreeAct.New(p.alias)) })
        DsSheetRow("image", "Icon…", { onClose(); callbacks.onProjectIcon(p.alias) }, unavailable = !iconOk, description = iconWhy)
        if (canRemove) DsSheetRow("trash", "Remove project…", { onClose(); onRemove(p) }, danger = true)
    } else {
        if (fromRail && p.alias != data.currentProject) DsMenuItem("Open", { onClose(); callbacks.onProject(p.alias) }, tick = false, icon = "folder")
        if (newWt) DsMenuItem("New worktree…", { onClose(); callbacks.onWorktree(WorktreeAct.New(p.alias)) }, tick = false, icon = "git-branch")
        DsMenuItem("Icon…", { onClose(); callbacks.onProjectIcon(p.alias) }, tick = false, unavailable = !iconOk, description = iconWhy, icon = "image")
        if (canRemove) DsMenuItem("Remove project…", { onClose(); onRemove(p) }, tick = false, danger = true, icon = "trash")
    }
}

/** The desktop switcher's items: every project as a choice (picture, name, dot), then the current one's own items, Add project. */
@Composable
internal fun SwitcherItems(data: ShellData, callbacks: ShellCallbacks, onClose: () -> Unit, onRemove: (ProjectSummary) -> Unit) {
    // As the web's shlSwitcher: the project's picture first, its name, its dot at the end; the open one filled.
    for (p in data.projects) DsMenuItem(
        p.name, { onClose(); callbacks.onProject(p.alias) }, selected = p.alias == data.currentProject, tick = false,
        leading = { DsProjectPicture(p.icon, dsProjectLetters(p.name), DsPicSize.S16) },
        trailing = projectDot(p)?.let { d -> @Composable { DsStatusDot(d.dot, live = d.live) } },
    )
    data.project?.let {
        DsMenuSeparator()
        ProjectMenuRows(it, data, sheetRows = false, fromRail = false, callbacks = callbacks, onClose = onClose, onRemove = onRemove)
    }
    DsMenuSeparator()
    if (!data.confined) DsMenuItem("Add project", { onClose(); callbacks.onAddProject() }, tick = false, icon = "plus")
    // Android only: a phone or tablet can pair with another Crundi (a browser has one server).
    DsMenuItem("Connect to another server", { onClose(); callbacks.onPairAnother() }, tick = false, icon = "link")
}

/** Remove project's question, as the web's shlRemoveProject: "Remove Atlas?", "Its files stay where they are.", then Remove and Cancel. */
private const val REMOVE_SAYS = "Its files stay where they are."

/** The question on the desktop shell: a menu under what opened it. */
@Composable
private fun RemoveProjectAsk(p: ProjectSummary, open: Boolean, onCancel: () -> Unit, onRemove: () -> Unit) {
    DsMenu(open, onCancel, title = "Remove ${p.name}?", description = REMOVE_SAYS) {
        DsMenuItem("Remove", onRemove, tick = false, danger = true, icon = "trash")
        DsMenuItem("Cancel", onCancel, tick = false, icon = "x")
    }
}

/** The question on the phone: a sheet with Remove (danger) and Cancel. */
@Composable
private fun RemoveProjectSheet(p: ProjectSummary, onCancel: () -> Unit, onRemove: () -> Unit) {
    DsBottomSheet(onDismiss = onCancel, title = "Remove ${p.name}?") {
        DsSheetInfo(REMOVE_SAYS)
        DsSheetRow("trash", "Remove", onRemove, danger = true)
        DsSheetRow("x", "Cancel", onCancel)
    }
}

// ─── The phone's project sheet ───

/**
 * The project sheet (3.4): a 48 row per project (picture, name, dot, the marks; the chosen one on --bg3 with a
 * tick), each with a grip to drag it into a new order; long press opens its menu. Then Add project, App settings
 * and Connect to another server.
 */
@Composable
private fun ProjectsSheet(data: ShellData, callbacks: ShellCallbacks, onDismiss: () -> Unit, onMenu: (String) -> Unit) {
    DsBottomSheet(onDismiss = onDismiss, title = "Projects") {
        if (data.projects.isEmpty()) Text(if (data.confined) "No projects yet." else "No projects yet. Add one below, or ask Claude in a chat.", style = DsType.Desc, modifier = Modifier.padding(DsDimens.S3))
        val wts = worktreesView()
        val store = LocalWorktrees.current
        ReorderList(data.projects, rowHeight = DsDimens.HRow, onReorder = callbacks.onReorder, reset = callbacks.reorderReset) { p, grip ->
            val hasWt = data.hasWorktrees && p.worktrees > 0
            val wtOpen = hasWt && p.alias in wts.open
            Column {
                ProjectRow(p, p.alias == data.currentProject && (data.currentWorktree == null || !wtOpen), small = false, grip = grip, onClick = { onDismiss(); callbacks.onProject(p.alias) }, onLongClick = { onMenu(p.alias) },
                    trailing = if (hasWt) ({ WorktreeArrow(p, wtOpen) { store?.toggle(p.alias) } }) else null)
                // Opening one, or a pane or dialog of one, leaves the sheet.
                if (wtOpen) WorktreeRowsUnder(p, wts, data.currentWorktree, data.folderDots, small = false, indent = DsDimens.S2 + DsDimens.S6 + DsDimens.S2) { a ->
                    if (a !is WorktreeAct.Prune) onDismiss()
                    callbacks.onWorktree(a)
                }
            }
        }
        DsMenuSeparator()
        if (!data.confined) DsSheetRow("plus", "Add project", { onDismiss(); callbacks.onAddProject() })
        DsSheetRow("settings", "App settings", { onDismiss(); callbacks.onAppSettings() })
        DsSheetRow("link", "Connect to another server", { onDismiss(); callbacks.onPairAnother() })
    }
}

/**
 * A project's row in the sheet (48) and the expanded list (36): picture, name (truncating), status dot, the
 * marks (clock for scheduled tasks; factory --warn when it needs you, --t3 running; heartbeat with "2/3" in
 * --ok while a service runs, --t3 when all are stopped, still), a tick when chosen, and the drag grip.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun ProjectRow(p: ProjectSummary, selected: Boolean, small: Boolean, grip: Modifier, onClick: () -> Unit, onLongClick: () -> Unit, trailing: (@Composable () -> Unit)? = null) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    // The grip stands outside the row's press: a long press on the row opens its menu, a drag on the grip moves
    // it, and one gesture never does both (F203).
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = if (small) DsDimens.RailRow else DsDimens.HRow)
            .background(if (selected || pressed) DsColors.Selected else Color.Transparent, DsDimens.ShapeSheetRow),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BoxWithConstraints(
            Modifier
                .weight(1f)
                .heightIn(min = if (small) DsDimens.RailRow else DsDimens.HRow)
                .combinedClickable(interactionSource = src, indication = null, role = Role.Button, onLongClick = onLongClick, onLongClickLabel = "Project menu", onClick = onClick)
                .semantics { contentDescription = projectSentence(p) }
                .padding(start = DsDimens.S2),
            contentAlignment = Alignment.CenterStart,
        ) {
            // The name keeps RowNameKeep; short of room its marks give way first (schedule, services, a factory that
            // does not need you). The dot never goes. In the 240 list the tick goes too: the row's highlight says it.
            val tick = selected && !small
            val measurer = rememberTextMeasurer()
            val density = LocalDensity.current
            val heartText = "${p.servicesRunning}/${p.servicesTotal}"
            val heartStyle = DsType.Meta.merge(DsType.Figures)
            val show = with(density) {
                val dot = projectDot(p) != null
                val room = maxWidth - DsDimens.Pic24 - DsDimens.S2 - DsDimens.RowNameKeep - DsDimens.S2 -
                    (if (dot) DsDimens.Dot + DsDimens.S2 else 0.dp) - (if (tick) DsDimens.IconRow + DsDimens.S2 else 0.dp)
                val heartW = if (p.hasService) (DsDimens.IconRow + DsDimens.S05).toPx() + measurer.measure(heartText, heartStyle, maxLines = 1).size.width else null
                projectMarksShown(room.toPx(), if (p.scheduled) DsDimens.IconRow.toPx() else null, p.factory?.let { DsDimens.IconRow.toPx() to (it == FactoryMark.Needs) }, heartW, (DsDimens.S1 + DsDimens.S05).toPx())
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsProjectPicture(p.icon, dsProjectLetters(p.name), DsPicSize.S24)
                Text(p.name, style = if (small) DsType.Label else DsType.SheetRow, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                projectDot(p)?.let { DsStatusDot(it.dot, live = it.live) }
                ProjectMarks(p, show)
                if (tick) DsIcon("check", size = DsDimens.IconRow, tint = DsColors.T1)
            }
        }
        trailing?.invoke()
        Box(grip.padding(horizontal = DsDimens.S1).size(DsDimens.IbRow).semantics { contentDescription = "Drag to reorder" }, contentAlignment = Alignment.Center) {
            DsIcon("menu", size = DsDimens.IbRowIcon, tint = DsColors.T3)
        }
    }
}

/**
 * Which of a project's marks (schedule, factory, services) stand beside a name kept at its least: short of [room] they
 * give way in this order, schedule, services, then a factory that does not need you; one that needs you stays. Widths
 * are each mark's own (null: it has none); [gap] lies between two. The same rule as the PC's `rail::shown_marks`.
 */
internal fun projectMarksShown(room: Float, sched: Float?, factory: Pair<Float, Boolean>?, heart: Float?, gap: Float): BooleanArray {
    val w = floatArrayOf(sched ?: 0f, factory?.first ?: 0f, heart ?: 0f)
    val on = booleanArrayOf(sched != null, factory != null, heart != null)
    fun total(): Float { val n = on.count { it }; return (0..2).filter { on[it] }.sumOf { w[it].toDouble() }.toFloat() + gap * maxOf(0, n - 1) }
    for (i in intArrayOf(0, 2, 1)) {
        if (total() <= room) break
        if (i == 1 && factory?.second == true) continue
        on[i] = false
    }
    return on
}

/** The marks of a project: scheduled tasks, its factory, its services (still: never the old sweep). */
@Composable
private fun ProjectMarks(p: ProjectSummary, show: BooleanArray = booleanArrayOf(true, true, true)) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
        if (p.scheduled && show[0]) DsIcon("clock", size = DsDimens.IconRow, tint = DsColors.T3, contentDescription = "Has scheduled tasks")
        p.factory?.takeIf { show[1] }?.let { DsIcon("factory", size = DsDimens.IconRow, tint = if (it == FactoryMark.Needs) DsColors.Warn else DsColors.T3, contentDescription = if (it == FactoryMark.Needs) "A factory needs you" else "A factory is running") }
        if (p.hasService && show[2]) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
            val tint = if (p.liveService) DsColors.Ok else DsColors.T3
            DsIcon("heartbeat", size = DsDimens.IconRow, tint = tint)
            Text("${p.servicesRunning}/${p.servicesTotal}", style = DsType.Meta.merge(DsType.Figures).copy(color = tint), maxLines = 1)
        }
    }
}

/**
 * A list whose rows can be dragged by their grip into a new order. The row moves under the finger, swapping
 * with its neighbour past half a row; letting go calls [onReorder] with the new order of aliases (unchanged
 * when nothing moved). Nothing moves on its own.
 */
@Composable
private fun ReorderList(
    projects: List<ProjectSummary>,
    rowHeight: Dp,
    onReorder: (List<String>) -> Unit,
    modifier: Modifier = Modifier,
    reset: Int = 0,
    row: @Composable (ProjectSummary, Modifier) -> Unit,
) {
    // One order for the list's life (the running gesture keeps this same state), set from [projects] when it
    // changes, or [reset] goes up, while no row is held (F178).
    var order by remember { mutableStateOf(projects) }
    var dragging by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(projects, reset) { if (dragging == null) order = projects }
    var dy by remember { mutableFloatStateOf(0f) }
    val rowPx = with(LocalDensity.current) { rowHeight.toPx() }
    // The gesture outlives the swaps it makes: it is keyed on the row alone, and reads the order, the list it
    // started from and the callback as they are now (a key on the order would restart it at the first swap).
    val before by rememberUpdatedState(projects)
    val reorder by rememberUpdatedState(onReorder)
    Column(modifier) {
        for (p in order) key(p.alias) {
            val grip = Modifier.pointerInput(p.alias) {
                detectDragGestures(
                    onDragStart = { dragging = p.alias; dy = 0f },
                    onDragEnd = {
                        dragging = null; dy = 0f
                        val now = order.map { it.alias }
                        if (now != before.map { it.alias }) reorder(now)
                    },
                    onDragCancel = { dragging = null; dy = 0f; order = before },
                ) { change, drag ->
                    change.consume()
                    dy += drag.y
                    val i = order.indexOfFirst { it.alias == p.alias }
                    val j = when {
                        dy > rowPx / 2 && i < order.lastIndex -> i + 1
                        dy < -rowPx / 2 && i > 0 -> i - 1
                        else -> i
                    }
                    if (j != i) {
                        order = order.toMutableList().apply { add(j, removeAt(i)) }
                        dy -= (j - i) * rowPx
                    }
                }
            }
            val lifted = dragging == p.alias
            Box(Modifier.graphicsLayer { translationY = if (lifted) dy else 0f; shadowElevation = if (lifted) 8f else 0f }) { row(p, grip) }
        }
    }
}

/** The dot of a project by Q4: needs input and waiting --warn, working --ok and live, running --ok, parked only hollow, else none. */
fun projectDot(p: ProjectSummary): DsPanelState? = when {
    p.state == DotState.NeedsInput -> DsPanelState(DsDotKind.Warn, "Needs input")
    p.state == DotState.Working -> DsPanelState(DsDotKind.Ok, "Working", live = true)
    p.state == DotState.Waiting -> DsPanelState(DsDotKind.Warn, "Waiting")
    p.state == DotState.Running -> DsPanelState(DsDotKind.Ok, "Running")
    p.state == DotState.Error -> DsPanelState(DsDotKind.Bad, "Failed")
    p.parkedOnly -> DsPanelState(DsDotKind.Parked, "Closed while idle")
    else -> null
}

/** "2 of 3 services running · Has scheduled tasks · A factory needs you": the marks in words (the menu's description). */
fun projectMarksLine(p: ProjectSummary): String? = listOfNotNull(
    if (p.hasService) "${p.servicesRunning} of ${p.servicesTotal} services running" else null,
    if (p.scheduled) "Has scheduled tasks" else null,
    p.factory?.let { if (it == FactoryMark.Needs) "A factory needs you" else "A factory is running" },
).joinToString(" · ").ifEmpty { null }

/** "Atlas · 2 of 3 services running · Has scheduled tasks": the rail square's tooltip and label. */
fun projectSentence(p: ProjectSummary): String = listOfNotNull(p.name, projectDot(p)?.word, projectMarksLine(p)).joinToString(" · ")

// ─── Tabs (desktop shell) ───

/**
 * The grouped tabs (3.5), 40: Workbench, "+", the project's tools, then a divider and "This server" and the
 * machine tools. When they do not fit, the machine tools fold into More first, from the right, then the project
 * tools; Workbench, "+" and the current tab never fold. Measured in one layout pass (no timer, no second frame).
 */
@Composable
private fun ShellTabsBar(data: ShellData, current: ShellTab?, onTab: (ShellTab) -> Unit, callbacks: ShellCallbacks) {
    val tabs = ShellTabs.shown(data.currentProject != null, data.confined)
    var moreOpen by remember { mutableStateOf(false) }
    var addOpen by remember { mutableStateOf(false) }
    var layoutOpen by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxWidth().height(DsDimens.Tabs).background(DsColors.Bg0).hairlineBelow().padding(horizontal = DsDimens.S3), contentAlignment = Alignment.CenterStart) {
        SubcomposeLayout(Modifier.fillMaxWidth()) { c ->
            val loose = Constraints(maxHeight = c.maxHeight)
            val gap = DsDimens.TabsGap.roundToPx()
            fun tabNode(t: ShellTab) = subcompose("tab-" + t.key) { TabWithMark(t, data, t.key == current?.key) { onTab(t) } }.first().measure(loose)
            val measured = tabs.associateWith { tabNode(it) }
            val plus = if (data.currentProject != null) subcompose("plus") {
                Box {
                    DsIconButton("plus", "Add to the workbench", { addOpen = true }, open = addOpen)
                    AddMenu(addOpen, { addOpen = false }, callbacks, data.collaborator, onLayout = { addOpen = false; layoutOpen = true })
                    LayoutMenu(layoutOpen, { layoutOpen = false }, callbacks)
                }
            }.first().measure(loose) else null
            val label = subcompose("server-label") { ServerLabel() }.first().measure(loose)
            val moreProbe = subcompose("more-probe") { DsTab("More", false, {}, icon = "grid", chevron = true) }.first().measure(loose)
            // Fold from the right: machine tools first (Settings … Services), then project tools (Schedule … Git).
            val foldOrder = tabs.filter { it.group == TabGroup.Server }.reversed() + tabs.filter { it.group == TabGroup.Project && it.key != ShellTabs.Workbench.key }.reversed()
            val folded = LinkedHashSet<ShellTab>()
            fun widthNow(): Int {
                val shown = tabs.filter { it !in folded }
                val serverShown = shown.any { it.group == TabGroup.Server }
                var w = shown.sumOf { measured.getValue(it).width } + gap * shown.size + (plus?.width ?: 0) + gap
                if (serverShown) w += label.width + gap
                if (folded.isNotEmpty()) w += moreProbe.width + gap
                return w
            }
            for (t in foldOrder) {
                if (widthNow() <= c.maxWidth) break
                if (t.key == current?.key) continue
                folded += t
            }
            val more = if (folded.isNotEmpty()) subcompose("more") {
                // As the web's shlMoreMarks (F244): a dot while a folded tab has a mark (--warn for a count, --ok for
                // Settings' update), its words listing them; and More is the current tab when the open one is inside it.
                val (dot, said) = moreMarks(tabs.filter { it in folded }, data)
                Box {
                    DsTab(
                        "More", moreOpen || current in folded, { moreOpen = true },
                        Modifier.semantics { contentDescription = said },
                        icon = "grid", chevron = true, dot = dot,
                    )
                    DsMenu(moreOpen, { moreOpen = false }, alignEnd = true) {
                        val proj = tabs.filter { it in folded && it.group == TabGroup.Project }
                        val srv = tabs.filter { it in folded && it.group == TabGroup.Server }
                        for (t in proj) MoreMenuItem(t, data) { moreOpen = false; onTab(t) }
                        if (proj.isNotEmpty() && srv.isNotEmpty()) DsMenuSeparator()
                        if (srv.isNotEmpty()) Text("This server", style = DsType.Meta, modifier = Modifier.padding(horizontal = DsDimens.S2, vertical = DsDimens.S1))
                        for (t in srv) MoreMenuItem(t, data) { moreOpen = false; onTab(t) }
                    }
                }
            }.first().measure(loose) else null
            layout(c.maxWidth, c.maxHeight) {
                var x = 0
                fun put(p: Placeable) { p.place(x, (c.maxHeight - p.height) / 2); x += p.width + gap }
                var serverStarted = false
                for (t in tabs) {
                    if (t in folded) continue
                    if (t.group == TabGroup.Server && !serverStarted) { serverStarted = true; put(label) }
                    put(measured.getValue(t))
                    if (t.key == ShellTabs.Workbench.key && plus != null) put(plus)
                }
                more?.let { put(it) }
            }
        }
    }
}

/** A tab with its mark: Factories' and Secrets' counts in mono --t3 after the label, Settings' update as a 6 --ok dot. */
@Composable
private fun TabWithMark(t: ShellTab, data: ShellData, selected: Boolean, onClick: () -> Unit) {
    val mark = ShellTabs.mark(t, data)
    Row(verticalAlignment = Alignment.CenterVertically) {
        DsTab(t.label, selected, onClick, icon = t.icon)
        if (mark > 0) Text(mark.toString(), style = DsType.Meta.merge(DsType.Figures), modifier = Modifier.padding(start = DsDimens.S05))
        if (mark < 0) Box(Modifier.padding(start = DsDimens.S05).size(DsDimens.Dot).background(DsColors.Ok, CircleShape).semantics { contentDescription = "Update available" })
    }
}

/**
 * The tab bar's More mark (the web's shlMoreMarks): --warn while a folded tab has a count, --ok when only Settings'
 * update dot is folded, none otherwise; and its words, "More tabs: Secrets 2; Settings, update available".
 */
internal fun moreMarks(folded: List<ShellTab>, data: ShellData): Pair<DsDotKind?, String> {
    val marks = folded.map { it to ShellTabs.mark(it, data) }.filter { it.second != 0 }
    val dot = when {
        marks.isEmpty() -> null
        marks.any { it.second > 0 } -> DsDotKind.Warn
        else -> DsDotKind.Ok
    }
    val said = "More tabs" + if (marks.isEmpty()) "" else ": " + marks.joinToString("; ") { (t, m) -> t.label + if (m > 0) " $m" else ", update available" }
    return dot to said
}

@Composable
private fun MoreMenuItem(t: ShellTab, data: ShellData, onClick: () -> Unit) {
    val mark = ShellTabs.mark(t, data)
    DsMenuItem(t.label, onClick, tick = false, icon = t.icon, trailing = when {
        mark > 0 -> ({ Text(mark.toString(), style = DsType.Meta.merge(DsType.Figures)) })
        mark < 0 -> ({ Box(Modifier.size(DsDimens.Dot).background(DsColors.Ok, CircleShape)) })
        else -> null
    })
}

/** The divider and "This server" (12 --t3) before the machine tools. */
@Composable
private fun ServerLabel() {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Box(Modifier.width(DsDimens.Hairline).height(DsDimens.S5).background(DsColors.Line))
        Text("This server", style = DsType.Meta, maxLines = 1, softWrap = false)
    }
}

/** The "+" menu (3.12): every pane kind, then Share the width out again, then Layout (the presets, a menu of its own). */
@Composable
private fun AddMenu(open: Boolean, onClose: () -> Unit, callbacks: ShellCallbacks, collaborator: Boolean, onLayout: () -> Unit) {
    DsMenu(open, onClose) {
        for (k in PaneKind.addable(collaborator)) DsMenuItem(k.label, { onClose(); callbacks.onAdd(k) }, tick = false, icon = k.icon)
        DsMenuSeparator()
        DsMenuItem("Share the width out again", { onClose(); callbacks.onFit() }, tick = false, description = "Give every panel the same room", icon = "move")
        DsMenuItem("Layout", onLayout, tick = false, icon = "grid", trailing = { DsIcon("chevron-right", size = DsDimens.MiValueChevron, tint = DsColors.T3) })
    }
}

/** The five layout presets (Q9b). */
@Composable
private fun LayoutMenu(open: Boolean, onClose: () -> Unit, callbacks: ShellCallbacks) {
    DsMenu(open, onClose, title = "Layout") {
        for (p in WbPreset.entries) DsMenuItem(p.label, { onClose(); callbacks.onPreset(p) }, tick = false, leading = { WbPresetIcon(p) })
    }
}

// ─── The phone's bottom bar and More ───

/** The bottom bar (3.8): Workbench, Kanban, Git, Inbox (count), More. Each opens that tab; More opens its sheet. */
@Composable
private fun PhoneBottomBar(data: ShellData, current: ShellTab?, route: String?, onTab: (ShellTab) -> Unit, callbacks: ShellCallbacks, onMore: () -> Unit) {
    val inInbox = route?.startsWith(Routes.INBOX) == true
    // The inbox is the owner's (the web's ibxHere).
    val items = listOfNotNull(
        DsNavItem(ShellTabs.Workbench.key, "terminal", "Workbench"),
        DsNavItem(ShellTabs.Kanban.key, "kanban", "Kanban"),
        DsNavItem(ShellTabs.Git.key, "git-branch", "Git"),
        if (data.collaborator) null else DsNavItem("inbox", "mail", "Inbox", if (data.hasInbox) data.inboxUnread else 0),
        DsNavItem("more", "grid", "More"),
    )
    val now = when {
        inInbox -> "inbox"
        current?.key in ShellTabs.inBottomBar -> current?.key
        current != null -> "more"
        else -> null
    }
    DsBottomNav(items, now, { key ->
        when (key) {
            "inbox" -> callbacks.onInbox()
            "more" -> onMore()
            else -> ShellTabs.all.firstOrNull { it.key == key }?.let(onTab)
        }
    })
}

/**
 * The More sheet (3.8, the web's shlMoreDraw): Jump to… first; a line; the project's tools not in the bar;
 * "This server" and the machine tools, each with its mark; "Widgets" and each widget chip (Q23); then, after
 * a line and when they apply, Things waiting on you, Telegram offline (it opens the connection sheet), and
 * What's new.
 */
@Composable
private fun MoreSheet(data: ShellData, onTab: (ShellTab) -> Unit, callbacks: ShellCallbacks, onDismiss: () -> Unit, onConnection: () -> Unit) {
    DsBottomSheet(onDismiss = onDismiss, title = "More") {
        DsSheetRow("search", "Jump to\u2026", { onDismiss(); callbacks.onJump() })
        val tabs = ShellTabs.more(data.currentProject != null, data.confined)
        val project = tabs.filter { it.group == TabGroup.Project }
        if (project.isNotEmpty()) DsMenuSeparator()
        for (t in project) MoreRow(t, data) { onDismiss(); onTab(t) }
        val server = tabs.filter { it.group == TabGroup.Server }
        if (server.isNotEmpty()) DsSheetGroup("This server")
        for (t in server) MoreRow(t, data) { onDismiss(); onTab(t) }
        if (data.chips.isNotEmpty()) DsSheetGroup("Widgets")
        // O7: each chip a row, its labelled value on the right (a complex widget's face shows in the top bar only);
        // a native widget's chip.view in its place, at most 200 (6b).
        for (c in data.chips) WidgetChipRow(
            c.title, c.label, c.value, c.approve, { onDismiss(); callbacks.onChip(c.id) },
            face = if (c.native) ({ WidgetNativeFace(data.currentProject.orEmpty(), c.id, c.title, c.label, c.value) }) else null,
        )
        DsMenuSeparator()
        if (data.approvals > 0 && !data.confined) DsSheetRow("shield", "Things waiting on you", { onDismiss(); callbacks.onApprovals() }, value = data.approvals.toString(), mono = true)
        if (data.telegram?.let { it.configured && !it.connected } == true) DsSheetRow("send", "Telegram offline", onConnection, description = "The bot is set up but not connected")
        DsSheetRow("star", "What\u2019s new", { onDismiss(); callbacks.onWhatsNew() })
    }
}

@Composable
private fun MoreRow(t: ShellTab, data: ShellData, onClick: () -> Unit) {
    val mark = ShellTabs.mark(t, data)
    DsSheetRow(t.icon, t.label, onClick, value = if (mark > 0) mark.toString() else null, mono = true, trailing = if (mark < 0) ({ DsStatusDot(DsDotKind.Ok, label = "Update available") }) else null)
}

// ─── Kept from today ───

/** Which workbench pane is full screen, if any: the shell hides all its chrome for it. */
object FullScreen {
    var pane by mutableStateOf<String?>(null)
}

/** The name's place for a moment after a new inbox message: the envelope and its first line ("New message" when unknown); still, no pulse. */
@Composable
internal fun NewMessageFlash(onInbox: () -> Unit, line: String? = null) {
    Row(
        Modifier.heightIn(min = DsDimens.HSm).background(DsColors.Bg2, DsDimens.ShapeCtl).clickable(onClickLabel = "Open the inbox", onClick = onInbox).padding(horizontal = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05),
    ) {
        DsIcon("mail", size = DsDimens.IconBtn, tint = DsColors.T1)
        Text(line?.takeIf { it.isNotBlank() } ?: "New message", style = DsType.Label, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
    }
}

private fun Modifier.hairlineBelow(): Modifier = drawBehind {
    val y = size.height - DsDimens.Hairline.toPx() / 2
    drawLine(DsColors.Line, Offset(0f, y), Offset(size.width, y), DsDimens.Hairline.toPx())
}

private fun Modifier.hairlineRight(): Modifier = drawBehind {
    val x = size.width - DsDimens.Hairline.toPx() / 2
    drawLine(DsColors.Line, Offset(x, 0f), Offset(x, size.height), DsDimens.Hairline.toPx())
}

private val MARK_TARGET = 36.dp
private val MARK_HEAD = 26.dp
private val NAME_MIN = 36.dp
/**
 * The project switcher at its least, from its own parts (F268): its padding and gaps (four of 6), the 16 picture,
 * 36 of name (the web's .shl-proj__n min-width) and the 14 chevron, 90 in all.
 */
private val NAME_KEEP = (DsDimens.S1 + DsDimens.S05) * 4 + DsDimens.Pic16 + NAME_MIN + DsDimens.IconBtn
/** The jump search's width in the top bar (the web's .shl-search: flex 0 1 320, min 160). */
private val SEARCH_MIN = 160.dp
private val SEARCH_MAX = 320.dp
/** From this window width (dp) the desktop top bar has the jump search (3.1); the rest of the bar folds by fit. */
private const val SEARCH_FROM = 1180
/** From this width (dp) the names list takes the rail's place; under it, it lies over the workbench (F239). */
private const val NAMES_INLINE_FROM = 1024
private const val WORDMARK_FROM = 380
private const val FLASH_MS = 3_500L
private const val SHOW_AFTER_MS = 1_200L
private const val SLOW_AFTER_MS = 9_000L
private const val BACK_MS = 1_700L
const val ICON_CAP = "project-icon-own"
/** Icon…'s reason while the server's capabilities are not known yet (F182). */
const val ICON_CHECKING = "Checking what this server supports\u2026"

/** Whether the server takes a project's own icon: not known yet (no handshake word), yes, or no. */
enum class IconSupport { Checking, Yes, No }

/** [IconSupport] from what the handshake said: nothing yet is Checking; then project-icon-own listed or not. */
fun iconSupport(d: ShellData): IconSupport = when {
    ICON_CAP in d.capabilities -> IconSupport.Yes
    d.serverVersion.isEmpty() && d.capabilities.isEmpty() -> IconSupport.Checking
    else -> IconSupport.No
}
const val ICON_UNSUPPORTED = "This server does not support your own icons"
