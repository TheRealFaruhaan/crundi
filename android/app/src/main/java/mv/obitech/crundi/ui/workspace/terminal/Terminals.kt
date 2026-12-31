package mv.obitech.crundi.ui.workspace.terminal



import mv.obitech.crundi.ui.chats.RenameDialog
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsScreenBar
import mv.obitech.crundi.ui.ds.DsBreadcrumb
import mv.obitech.crundi.ui.ds.DsCrumb
import mv.obitech.crundi.ui.ds.DsBarMeta
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.theme.DsTheme
import androidx.compose.material3.Text
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.LiveStatus
import mv.obitech.crundi.api.TerminalStream
import mv.obitech.crundi.api.WorkersApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.folder
import mv.obitech.crundi.ui.chats.PcBar
import mv.obitech.crundi.ui.chats.PcPullFollow
import mv.obitech.crundi.ui.chats.PcPullRoute
import mv.obitech.crundi.ui.chats.TitleBy
import mv.obitech.crundi.ui.chats.rememberPcPullOpen
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.workbench.DropKind
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.LocalWorkbench
import mv.obitech.crundi.ui.workbench.PaneDrop
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.paneDropTarget
import mv.obitech.crundi.ui.workspace.rememberFilePicker
import mv.obitech.crundi.ui.workspace.rememberToast

// ─── State words ───

/** A terminal's state as its dot, as a pane's (paneState): working and idle --ok, waiting on someone --warn, ended --t3. */
fun dotOf(p: Pane): DsDotKind = when (p.state) {
    AgentState.Working -> DsDotKind.Ok
    AgentState.NeedsInput -> DsDotKind.Warn
    AgentState.Waiting -> DsDotKind.Warn
    AgentState.Idle -> DsDotKind.Ok
    AgentState.Exited -> if (p.status == "running") DsDotKind.Ok else DsDotKind.Idle
}

fun stateWords(p: Pane): String = when (p.state) {
    AgentState.Working -> "working"
    AgentState.NeedsInput -> "needs input"
    AgentState.Waiting -> "waiting"
    AgentState.Idle -> "idle"
    AgentState.Exited -> if (p.status == "exited") "exited" else "running"
}

// ─── One terminal ───

/** Everything a terminal screen draws, besides the emulator itself. */
data class TerminalUi(
    val title: String,
    val subtitle: String = "",
    val dot: DsDotKind = DsDotKind.Ok,
    val exited: Int? = null,
    val fontSize: Int = 12,
    val input: String = "",
    val connected: Boolean = true,
    /** The key tray is open (one setting for the device: TermTrayPref). */
    val tools: Boolean = false,
    /** Select mode: plain selectable text instead of the live view. */
    val selecting: Boolean = false,
    val upload: TermUpload? = null,
    /** The PC this terminal's Claude runs on (as a chat's); null when it runs here. */
    val pc: ChatPc? = null,
    /** Bringing its changes back from the PC now (the one-request way of an older server). */
    val pulling: Boolean = false,
    /** The server offers the look first, progress and Cancel ("pc-pull"): the button opens the sheet, as a chat's. */
    val pullOk: Boolean = false,
    /** The last notice the PC sent about it. */
    val notice: String = "",
)

/**
 * One terminal. Inside a workbench pane ([inPane]) the pane frame draws the
 * title, dot, text size and rename, so this draws only the view and its own
 * input at the foot (TermInputBar: the key tray, the field, Attach, Send), as
 * the web's terminal panel does. Full screen from a notification or a route,
 * it has its own top bar. The hold ring opens on the output (TerminalView);
 * [ringAt] and [ringOn] draw it held, for pictures.
 */
@Composable
fun TerminalScreen(
    ui: TerminalUi,
    emu: TermEmulator,
    version: Long,
    inPane: Boolean = false,
    onBack: () -> Unit = {},
    onSend: (String) -> Unit = {},
    onInput: (String) -> Unit = {},
    onSubmit: () -> Unit = {},
    onFont: (Int) -> Unit = {},
    onRename: () -> Unit = {},
    onTools: () -> Unit = {},
    onSelect: () -> Unit = {},
    onAttach: (() -> Unit)? = null,
    onSize: (Int, Int) -> Unit = { _, _ -> },
    onPull: () -> Unit = {},
    ringAt: Offset? = null,
    ringOn: Int? = null,
    startAtTop: Boolean = false,
    modifier: Modifier = Modifier,
) {
    // On --bg0, the web's terminal (its TERM_BG): the output and, on the phone, the input at its foot (Issue 9).
    Column(modifier.fillMaxSize().background(DsColors.Bg0).then(if (inPane) Modifier else Modifier.imePadding())) {
        if (!inPane) DsTheme {
            DsScreenBar(
                crumbs = {
                    DsIconButton("arrow-left", "Back", onBack, phone = true)
                    DsStatusDot(ui.dot)
                    DsBreadcrumb(listOf(DsCrumb(ui.title)))
                },
                meta = if (ui.subtitle.isEmpty()) null else ({ DsBarMeta { Text(ui.subtitle, maxLines = 1) } }),
                actions = {
                    DsIconButton("minus", "Smaller text", { onFont(-1) }, phone = true)
                    DsIconButton("plus", "Larger text", { onFont(1) }, phone = true)
                    DsIconButton("pencil", "Rename terminal", onRename, phone = true)
                },
            )
        }
        ui.pc?.let { PcBar(it, ui.pulling, onPull, sheet = ui.pullOk) }
        DsTheme {
            val line = Modifier.fillMaxWidth().padding(DsDimens.S2)
            if (ui.notice.isNotEmpty()) DsAlertLine(DsAlertTone.Info, ui.notice, line)
            if (ui.exited != null) DsAlertLine(DsAlertTone.Warn, "The process ended (code ${ui.exited}). Close this terminal or open a new one.", line, icon = "alert-triangle")
            else if (!ui.connected) DsAlertLine(DsAlertTone.Warn, "Reconnecting to the server", line, icon = "refresh")
        }
        // The field grows to 40% of the panel (the web's termGrow), then scrolls.
        BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
            val fieldMax = maxHeight * DsDimens.ComposerMaxShare
            Column(Modifier.fillMaxSize()) {
                TerminalView(
                    emu, version, ui.fontSize, Modifier.weight(1f).fillMaxWidth(), onSize = onSize,
                    onKey = if (ui.exited == null) onSend else null,
                    selecting = ui.selecting, onSelect = onSelect, ringAt = ringAt, ringOn = ringOn, follow = !startAtTop,
                )
                TermInputBar(
                    ui.input, onInput, onSubmit,
                    // A tray key's bytes follow the program's cursor-key mode at the moment it is pressed.
                    onKey = { k -> onSend(TermKeyMap.bytes(k, emu.appCursorKeys)) },
                    toolsOpen = ui.tools, onTools = onTools,
                    onAttach = onAttach, upload = ui.upload,
                    enabled = ui.exited == null,
                    maxFieldHeight = fieldMax,
                )
            }
        }
    }
}

/** One terminal, live: output into the emulator, keys and text back out. */
@Composable
fun TerminalRoute(id: String) {
    val services = LocalAppServices.current
    val api = services.api
    val nav = LocalNavigator.current
    val toast = rememberToast()
    val scope = rememberCoroutineScope()
    val pane = LocalPane.current
    val wb = LocalWorkbench.current
    val stream: TerminalStream = remember(id) { api.terminal(id) }
    val emu = remember(id) { TermEmulator(60, 30) }
    var version by remember { mutableLongStateOf(0L) }
    var exited by remember { mutableStateOf<Int?>(null) }
    var fontSize by rememberSaveable { mutableIntStateOf(12) }
    var input by rememberSaveable { mutableStateOf("") }
    // The key tray: one setting for the device, shared by every terminal (TermTrayPref).
    val ctx = LocalContext.current
    val tools by remember { TermTrayPref.state(ctx) }
    var selecting by remember { mutableStateOf(false) }
    var upload by remember { mutableStateOf<TermUpload?>(null) }
    var renaming by remember { mutableStateOf(false) }
    var pulling by remember { mutableStateOf(false) }
    // "Bring changes back" as a chat's (ui.chats.PcPull): the sheet where the server offers it.
    val shellData by services.shell.state.collectAsStateWithLifecycle()
    val pullOk = WorkersApi.pullSupported(shellData.capabilities)
    var pullSheet by remember(id) { mutableStateOf(false) }
    val pullOpen = rememberPcPullOpen()
    val live by remember(api, id) { api.events.state.map { s -> s?.terminals?.firstOrNull { it.id == id } } }.collectAsState(initial = null)
    val status by remember(api) { api.socket.status }.collectAsState(initial = null)
    val project = live?.folder ?: services.shell.state.collectAsStateWithLifecycle().value.currentFolder

    LaunchedEffect(id) {
        emu.respond = { stream.input(it) }
        stream.output.collect { chunk ->
            emu.write(chunk)
            TerminalStream.exitCode(chunk)?.let { exited = it }
            version = emu.version
        }
    }
    fun send(s: String) { if (exited == null && s.isNotEmpty()) stream.input(s) }
    // Something dragged here from another pane (a file, a task, an idea) goes
    // to the shell as typed, as the web's drop on a terminal: a trailing space
    // so the next word does not run into it, and several lines as one
    // bracketed paste so the first newline does not run it. The terminal
    // becomes the pane in use.
    LaunchedEffect(id) {
        PaneDrop.inserts.collect { ins ->
            if (ins.key != "term:$id") return@collect
            send(if (ins.text.contains('\n')) "\u001b[200~" + ins.text + "\u001b[201~" else ins.text + " ")
            if (pane != null && wb != null) wb.panes()[pane.key]?.let { wb.focus(it) }
        }
    }
    val pick = rememberFilePicker { files ->
        val p = project ?: return@rememberFilePicker
        scope.launch {
            for (f in files) {
                upload = TermUpload(f.name, 0, f.size)
                runCatching { api.chats.attach(p, f.name, f.size, progress = { d, t -> upload = TermUpload(f.name, d, t) }, open = f.open) }
                    .onSuccess { a -> input = if (input.isEmpty() || input.endsWith(" ")) input + a.path else input + " " + a.path }
                    .onFailure { toast("Upload failed: " + errorText(it)) }
            }
            upload = null
        }
    }
    // In a pane the frame's A- / A+ sets the size, as the web's pane menu does.
    val size = if (pane != null) (12 * pane.fontScale).toInt().coerceIn(8, 22) else fontSize
    // The key tray steps aside while a chat pane is the one in use (spec 8, as the web's mobile tool panel).
    val chatFocused = pane != null && wb?.focused?.let { k -> wb.panes()[k]?.kind == PaneKind.Chat } == true
    TerminalScreen(
        TerminalUi(
            title = live?.label?.ifEmpty { null } ?: emu.title ?: "Terminal",
            subtitle = (live?.project ?: "") + (live?.let { " · " + stateWords(it) } ?: ""),
            dot = live?.let(::dotOf) ?: DsDotKind.Idle,
            exited = exited, fontSize = size, input = input,
            connected = status != LiveStatus.Reconnecting && status != LiveStatus.Offline,
            tools = tools && !chatFocused, selecting = selecting, upload = upload,
            pc = live?.runsOn, pulling = pulling, pullOk = pullOk, notice = live?.notice.orEmpty(),
        ),
        emu, version,
        inPane = pane != null && !pane.full,
        onBack = { nav.back() },
        onSend = ::send,
        onInput = { input = it },
        onSubmit = {
            // An empty Send is Enter; text goes as a whole line (termSubmitBytes).
            val text = input
            input = ""
            send(termSubmitBytes(text, emu.bracketedPaste))
        },
        onFont = { d -> fontSize = (fontSize + d).coerceIn(8, 20) },
        onRename = { renaming = true },
        onTools = { TermTrayPref.set(ctx, !tools) },
        onSelect = { selecting = !selecting },
        onAttach = if (project != null) pick else null,
        onSize = { c, r -> emu.resize(c, r); version = emu.version; stream.resize(c, r) },
        onPull = {
            // A terminal on a PC: bring its changes back, as a chat's. The sheet
            // (look first, progress, Cancel) on a server with "pc-pull"; else
            // the one request (POST /api/workers chat-pull).
            if (pullOk) pullSheet = true
            else if (!pulling) {
                pulling = true
                scope.launch {
                    runCatching { api.workers.pullChat(id) }
                        .onSuccess { toast(it.words) }
                        .onFailure { e ->
                            val m = errorText(e)
                            toast(if (m == ErrorWords.NOT_SUPPORTED) m else "Could not bring the changes back: $m")
                        }
                    pulling = false
                }
            }
        },
        modifier = Modifier.paneDropTarget("term:$id", DropKind.Terminal)
            .then(if (PaneDrop.hovered("term:$id")) Modifier.border(DsDimens.FocusWidth, DsColors.Accent) else Modifier),
    )
    if (pullSheet) PcPullRoute(api, id, live?.runsOn?.name.orEmpty(), onOpen = pullOpen) { pullSheet = false }
    // The sheet is shut and a pull is going: its end is said in a toast.
    PcPullFollow(api, id, on = pullOk && live?.runsOn != null, pulling = live?.runsOn?.pulling == true, pcName = live?.runsOn?.name.orEmpty(), sheetOpen = pullSheet) { words, _ -> toast(words) }
    if (renaming) {
        var name by remember { mutableStateOf(live?.title.orEmpty()) }
        RenameDialog(
            "Rename terminal", name, { name = it }, placeholder = "Terminal",
            onSave = {
                renaming = false
                // The person's rename: theirs from then on. Not sent when nothing was changed.
                TitleBy.toSend(live?.title.orEmpty(), name)?.let { t ->
                    scope.launch { runCatching { api.terminals.rename(id, t) }.onFailure { toast("Could not rename it: " + errorText(it)) } }
                }
            },
            onDismiss = { renaming = false },
            onLetClaude = if (TitleBy.offered(live)) ({
                renaming = false
                scope.launch {
                    runCatching { api.terminals.autoTitle(id) }
                        .onSuccess { toast(TitleBy.words(it, chat = false)) }
                        .onFailure { toast("Could not give the title back to Claude: " + errorOrUnsupported(it)) }
                }
            }) else null,
        )
    }
}

/**
 * What a parked terminal last showed (GET /api/panes/<id>/preview), drawn
 * through the emulator, for behind the parked veil's blur and Resume.
 */
@Composable
fun TerminalPreview(id: String) {
    val api = LocalAppServices.current.api
    val emu = remember(id) { TermEmulator(80, 24) }
    var version by remember { mutableLongStateOf(0L) }
    LaunchedEffect(id) {
        runCatching { api.terminals.preview(id) }.onSuccess { p -> if (p.screen.isNotEmpty()) { emu.write(p.screen); version = emu.version } }
    }
    TerminalView(emu, version, 11, Modifier.fillMaxSize())
}
