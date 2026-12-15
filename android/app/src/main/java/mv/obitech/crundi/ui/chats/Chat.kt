package mv.obitech.crundi.ui.chats

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.text.format.DateFormat
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.io.OutputStream
import java.net.URI
import java.net.URLDecoder
import java.time.Instant
import java.util.Calendar
import kotlin.reflect.KProperty
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.Downloads
import mv.obitech.crundi.MediaDownloads
import mv.obitech.crundi.Pickers
import mv.obitech.crundi.api.ApiRequest
import mv.obitech.crundi.api.ChatWatchdog
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.WorkersApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatAgent
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatMedia
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.api.model.ChatScheduleItem
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.ChatSuggestion
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.PendingInjection
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.ui.components.BadgeKind
import mv.obitech.crundi.ui.components.Banner
import mv.obitech.crundi.ui.components.ButtonKind
import mv.obitech.crundi.ui.components.CrundiButton
import mv.obitech.crundi.ui.components.CrundiDialog
import mv.obitech.crundi.ui.components.DialogCard
import mv.obitech.crundi.ui.components.ErrorWords
import mv.obitech.crundi.ui.components.ListRow
import mv.obitech.crundi.ui.components.LoadingState
import mv.obitech.crundi.ui.components.LocalLinkTap
import mv.obitech.crundi.ui.components.LocalPathTap
import mv.obitech.crundi.ui.components.errorOrUnsupported
import mv.obitech.crundi.ui.components.errorText
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPicSize
import mv.obitech.crundi.ui.ds.DsPlanPill
import mv.obitech.crundi.ui.ds.DsPlanStatus
import mv.obitech.crundi.ui.ds.DsProjectPicture
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.dsPlanStatus
import mv.obitech.crundi.ui.ds.dsProjectLetters
import mv.obitech.crundi.ui.icons.CrundiIcon
import mv.obitech.crundi.ui.mini.MiniChat
import mv.obitech.crundi.ui.mini.miniActivity
import mv.obitech.crundi.ui.mini.miniTarget
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.panels.WithPanelDock
import mv.obitech.crundi.ui.planning.FactoryRoutes
import mv.obitech.crundi.ui.planning.dashedBorder
import mv.obitech.crundi.ui.shell.ChatOnScreenEffect
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.Dimens
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.DropKind
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.PaneDrop
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.ParkedBody
import mv.obitech.crundi.ui.workbench.paneDropTarget
import mv.obitech.crundi.ui.workspace.files.FileViewDialog

/** A sheet over the chat. */
sealed interface ChatSheet {
    data object Menu : ChatSheet
    data object Mode : ChatSheet
    data object Model : ChatSheet
    data class Rename(val value: String) : ChatSheet
    data object Close : ChatSheet
    /** The subagents (kind "agent") or the background commands ("task"). */
    data class Agents(val kind: String = "agent") : ChatSheet
    data class Agent(val toolUseId: String) : ChatSheet
    data class Picture(val media: ChatMedia) : ChatSheet
    /** A video, open in its own player over everything. */
    data class Video(val media: ChatMedia) : ChatSheet
    /** The secrets pre-authorised for this chat (ChatSecrets.kt). */
    data object Secrets : ChatSheet
    /** "Bring changes back" from the PC this chat runs on: the look first, the bar, the result (PcPull.kt). */
    data object Pull : ChatSheet
    /** "Show the plan": the plan Claude wrote in plan mode, to read (the "…" sheet's first row, Q20). */
    data object Plan : ChatSheet
    /**
     * A question on the side (ChatSummaries.kt): being written until
     * [asked], then waiting, then its [answer] or why there is none ([error]).
     */
    data class Aside(val question: String = "", val asked: Boolean = false, val answer: String? = null, val error: String? = null) : ChatSheet
}

/**
 * "Show the plan" asked for from outside the chat: a workbench pane's plan
 * pill or its "…" row, where the chat's own header is not drawn. The chat
 * with that id opens its Plan sheet ([ChatSheet.Plan], the bubble's), as
 * [ChatSecretsBus] does for secrets and [ChatAsideBus] for a side question.
 */
object ChatPlanBus {
    private val flow = MutableSharedFlow<String>(extraBufferCapacity = 8)
    val opens: SharedFlow<String> get() = flow
    fun open(chatId: String) { flow.tryEmit(chatId) }
}

/** Everything the chat screen draws. */
data class ChatUi(
    val chat: ChatState,
    /** The list's row for it (title, factory role), when known. */
    val pane: Pane? = null,
    val draft: String = "",
    /**
     * The suggestion a message just went out over (its uuid, or its text):
     * hidden at once, as on the web, rather than flashing back in the moment
     * before the server says the chat is working and withdraws it.
     */
    val retiredSuggestion: String? = null,
    /** Bumped on each message sent from here: the log goes to the bottom and follows the reply. */
    val sentSeq: Int = 0,
    val uploads: List<UploadUi> = emptyList(),
    val stopArmed: Boolean = false,
    /** Mid-turn sends not yet echoed by the server. */
    val localPending: List<PendingInjection> = emptyList(),
    /** For each mid-turn send, the ids of your messages with that text already in the log when it went. */
    val localSentAt: Map<String, Set<String>> = emptyMap(),
    /** Folded things the person opened (tool ids; "!id" closes a live thought). */
    val open: Set<String> = emptySet(),
    /** Cards whose answer is on its way. */
    val busyEntries: Set<String> = emptySet(),
    val factoryDiffs: Map<String, String> = emptyMap(),
    val sheet: ChatSheet? = null,
    val notice: String? = null,
    val error: String? = null,
    val isBubble: Boolean = false,
    /** Inside a Workbench pane: the pane's frame draws the header, so this leaves its own out. */
    val inPane: Boolean = false,
    /** The composer's clock and its panel. */
    val schedule: ScheduleUi = ScheduleUi(),
    /** The keyboard's Enter sends (true) or makes a new line. */
    val enterSends: Boolean = true,
    /** The project's own icon (/api/project-icon?..), for the header's tile. */
    val projectIcon: String? = null,
    /** Show the panels docked to this chat (the live route turns it on). */
    val panelDock: Boolean = false,
    /** Waking it from sleep: how ("resume", "compact", "new"), null when not. */
    val waking: String? = null,
    /** Secrets can be pre-authorised for this chat (the server offers it; an owner's chat). */
    val secretsOk: Boolean = false,
    /** How many are pre-authorised now. */
    val secretGrants: Int = 0,
    /** The server makes recaps (capability "chat-recap"). */
    val recapOk: Boolean = false,
    /** The server answers side questions (capability "chat-aside"): /btw and "Ask on the side". */
    val asideOk: Boolean = false,
    /** The recap closed here or sent over (its key), hidden before the server's recap:null arrives. */
    val retiredRecap: String? = null,
    /** The composer's mic and voice mode (ChatVoice); null hides the mic. */
    val voice: ChatVoiceUi? = null,
    /** The mic's last levels, for the recording bar (ChatVoiceSession.levels). */
    val voiceLevels: StateFlow<List<Float>>? = null,
    /** "Bring changes back" is on its way (a chat on a PC; the one-request way of an older server). */
    val pulling: Boolean = false,
    /** The server offers the look first, progress and Cancel (capability "pc-pull"): the button opens the sheet. */
    val pullOk: Boolean = false,
    /** The person typed this chat's title (TitleBy): a small pencil after it. */
    val titleMine: Boolean = false,
    /** The title is held, so the rename dialog offers "Let Claude name it". */
    val titleOffer: Boolean = false,
) {
    /** The PC this chat's Claude runs on, when it runs on one (null on older servers). */
    val runsOn get() = chat.runsOn ?: pane?.runsOn
    /** Put to sleep (parked): the live state's row for it says so (ChatSleep). */
    val asleep get() = ChatSleep.asleep(pane)
    val title get() = pane?.label?.takeIf { it.isNotEmpty() } ?: chat.title.ifEmpty { "Chat" }
    val pending get() = chat.pendingInjections + localPending.filter { l -> chat.pendingInjections.none { it.uuid == l.uuid && l.uuid.isNotEmpty() } }
    val busy get() = chat.state == AgentState.Working || pending.isNotEmpty()
    /** The recap card's recap, when there is one to show. */
    val recap get() = ChatRecaps.shown(chat.recap, recapOk, retiredRecap)
}

/** Everything the chat screen can be asked to do. */
interface ChatActions : EntryActions, ComposerActions, ScheduleActions {
    fun back() {}
    fun sheet(s: ChatSheet?) {}
    fun setMode(mode: String) {}
    fun setModel(model: String) {}
    fun rename(title: String) {}
    /** "Let Claude name it": the person gives the title back (TitleBy). */
    fun letClaudeName() {}
    fun close() {}
    fun park() {}
    fun bubble() {}
    fun openInMain() {}
    fun dismissAgents() {}
    /** Wake a sleeping chat: "resume", "compact" or "new" (ParkedBody's buttons). */
    fun wake(mode: String) {}
    /** Close the recap card. */
    fun dismissRecap() {}
    /** Ask [question] on the side; the answer shows in the sheet. */
    fun askAside(question: String) {}
    /**
     * A chat on a PC: "Bring changes back". With "pc-pull" the sheet opens
     * (what would come, then the bar, then where it went); on an older
     * server it is one request (POST /api/workers chat-pull).
     */
    fun pullChanges() {}
    /** "Part of a factory · Open the live graph": the run [runId] this chat belongs to. */
    fun openFactory(runId: String) {}
    /** Stop Claude at once, without arming: the sheet's two taps were the asking. */
    fun stopNow() {}
}

private fun activity(c: ChatState): String? {
    if (c.state != AgentState.Working) return null
    val last = c.visible.lastOrNull() ?: return "Working"
    if (last.streaming || (last.kind == "tool" && last.status == "running")) return null
    return when (last.kind) { "user" -> "Thinking"; "tool" -> "Working"; else -> "Working" }
}

/**
 * One chat: the conversation, live, and the composer. Full screen and in a
 * bubble it has the compact page's own header (crundi-chat-page.js #cp-head:
 * back, the project's tile, the chat's title over its state and project, the
 * menu); inside a Workbench pane the pane's frame is the header. The pane's
 * text size (A-/A+) scales every word in it.
 */
@Composable
fun ChatScreen(ui: ChatUi, actions: ChatActions, modifier: Modifier = Modifier, secretsSheet: @Composable () -> Unit = {}, pullSheet: @Composable () -> Unit = {}) {
    val c = ui.chat
    val pane = LocalPane.current
    val d = LocalDensity.current
    // A file path in Claude's text: a tap offers to open it in the file
    // viewer or copy it (the web opens it on click and offers copy on hover).
    var pathMenu by remember { mutableStateOf<String?>(null) }
    var viewing by remember { mutableStateOf<String?>(null) }
    var linkMenu by remember { mutableStateOf<String?>(null) }
    CompositionLocalProvider(
        LocalDensity provides Density(d.density, d.fontScale * (pane?.fontScale ?: ChatTextSize.scale(LocalContext.current))),
        LocalPathTap provides { p: String -> pathMenu = p },
        LocalLinkTap provides { u: String -> linkMenu = u },
    ) {
    // A file (or folder) dragged here from Files: its reference goes into the
    // message box, as dropping it on a chat does on the web.
    val draftNow = rememberUpdatedState(ui.draft)
    LaunchedEffect(c.id) {
        PaneDrop.inserts.collect { ins ->
            if (ins.key == "chat:" + c.id) { val d0 = draftNow.value; actions.draft(if (d0.isBlank()) ins.text + " " else d0.trimEnd() + " " + ins.text + " ") }
        }
    }
    val dropHere = PaneDrop.hovered("chat:" + c.id)
    BoxWithConstraints(
        modifier.fillMaxSize().background(CrundiColors.BgPrimary).miniTarget(c.id, "root").miniActivity(c.id)
            .paneDropTarget("chat:" + c.id, DropKind.Chat)
            .then(if (dropHere) Modifier.border(2.dp, CrundiColors.Accent) else Modifier),
    ) {
        val tall = maxHeight
        // Wide enough for the chat's sheets to stand at their own width.
        val wide = maxWidth >= 600.dp
        // Mini (ui.mini) watches this chat: its state, the box, what is queued, the suggestion.
        val sugOn = c.suggestion?.let { sug -> !ui.busy && !c.exited && sug.text.isNotBlank() && sug.uuid.ifEmpty { sug.text } != ui.retiredSuggestion } == true
        val asleep = ui.asleep
        // Asleep, Mini watches the sleeping view instead (ParkedBody's MiniParked).
        if (!asleep) MiniChat(c.id, if (c.exited) "exited" else c.state.wire, ui.draft, ui.pending.map { it.text }, sugOn)
        Column(Modifier.fillMaxSize().imePadding()) {
            if (!ui.inPane) ChatHeader(ui, actions)
            // Full screen and in the bubble the PC is in the header's line and "Bring changes back" in its sheet (3.13).
            if (ui.inPane) ui.runsOn?.let { PcBar(it, ui.pulling, actions::pullChanges, sheet = ui.pullOk) }
            if (!asleep && !c.loaded) { LoadingState(Modifier.weight(1f), text = "Opening the chat"); return@Column }
            if (asleep) Box(Modifier.weight(1f).fillMaxWidth()) { SleepingChat(ui, actions) } else {
            val entries = c.visible
            val act = activity(c)
            val list = rememberLazyListState(initialFirstVisibleItemIndex = (entries.size + 1).coerceAtLeast(0))
            val lastLen = entries.lastOrNull()?.let { it.text.length + it.status.length } ?: 0
            val density = LocalDensity.current.density
            // Following the end (ChatFollow in ChatJump.kt): only while the
            // reader is at the bottom. Scrolling up stops it, so a reply being
            // written never drags them back down; the bottom, the arrow or a
            // send starts it again.
            val follow = rememberChatFollow(list, density)
            suspend fun toEnd(animate: Boolean) = follow.toEnd(list, animate)
            // The keyboard opening keeps the newest message in view (ChatJump.kt).
            KeepBottomInView(list, follow) { toEnd(animate = false) }
            // Sending goes to the bottom, wherever the log was, and follows the reply.
            LaunchedEffect(ui.sentSeq) {
                if (ui.sentSeq == 0) return@LaunchedEffect
                follow.jumped()
                toEnd(animate = true)
            }
            // Back to the newest message (ChatJump.kt): shown well up the log, or
            // whenever the log has stopped following, with a dot once something
            // has come in below.
            val jumpFar by remember(list) { derivedStateOf { ChatJump.far(list.layoutInfo, density) } }
            val jumpShown by remember(list) { derivedStateOf { jumpFar || (!follow.following && !ChatJump.atEnd(list.layoutInfo, density)) } }
            var newBelow by remember { mutableStateOf(false) }
            var dockPx by remember { mutableStateOf(0) }
            LaunchedEffect(entries.size) { if (jumpShown) newBelow = true }
            LaunchedEffect(list) { snapshotFlow { ChatJump.atEnd(list.layoutInfo, density) }.collect { if (it) newBelow = false } }
            val jumpScope = rememberCoroutineScope()
            // New rows and a growing last one (a reply streaming in) keep the end in view, while following.
            LaunchedEffect(entries.size, lastLen, act, c.exited) {
                if (follow.shouldFollow) toEnd(animate = false)
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
              // Panels Claude docked to this chat sit above the conversation, at most 42% of it (ui.panels).
              DockedPanels(ui.panelDock, c.id) {
              Box(Modifier.fillMaxSize()) {
                LazyColumn(
                    Modifier.fillMaxSize(), state = list,
                    contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 12.dp, bottom = 48.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    // A batch of tool calls Claude Code has labelled folds into one row (ChatSummaries.kt).
                    items(foldToolBatches(entries, c.agents), key = { it.key }) { r ->
                        when (r) {
                            is ChatRow.One -> ChatEntryView(r.entry, c.id, ui.open, actions, c.agents, ui.busyEntries, ui.factoryDiffs)
                            is ChatRow.Batch -> ToolBatchRow(r, c.id, ui.open, actions, c.agents, ui.busyEntries)
                        }
                    }
                    if (act != null) item(key = "~activity") { Box(Modifier.miniTarget(c.id, "activity")) { ActivityRow(act) } }
                    if (c.exited) item(key = "~ended") {
                        Banner("This chat's Claude has ended" + (c.exitCode?.takeIf { it != 0 }?.let { " (code $it)" } ?: "") + ". Put it away and resume it from the Workbench, or start a new chat.", kind = BadgeKind.Neutral, icon = "info")
                    }
                }
                // Background commands and subagents, each a pill with a count (.cc-agbadges).
                val shown = c.agents.values.filter { !it.dismissed }
                // The floating dock (.cc-agdock): the badges, then the suggested
                // next message, at the right like a message of yours would be.
                Column(Modifier.align(Alignment.BottomEnd).padding(start = 40.dp, end = 10.dp, bottom = 8.dp).onSizeChanged { dockPx = it.height }, horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(Modifier.miniTarget(c.id, "badges"), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        AgentBadge("terminal", shown.filter { it.kind == "task" }, "background command", "background commands", actions::tasks)
                        AgentBadge("layers", shown.filter { it.kind != "task" }, "agent", "agents", actions::agents)
                    }
                    val sug = c.suggestion
                    if (sug != null && sugOn) SuggestionBubble(sug.text, { actions.useSuggestion(sug) }, actions::dismissSuggestion, Modifier.miniTarget(c.id, "sug"))
                }
                JumpToNewest(jumpShown, newBelow, {
                    newBelow = false
                    follow.jumped()
                    jumpScope.launch { toEnd(animate = true) }
                // Above the suggested reply, which runs across the dock; beside the badges alone it fits.
                }, Modifier.align(Alignment.BottomCenter).padding(bottom = if (sugOn) with(LocalDensity.current) { dockPx.toDp() } + 16.dp else 8.dp))
              }
              }
            }
            }
            // Where the chat stands, for someone coming back to it, just over the box.
            if (!asleep) ui.recap?.let { r -> RecapCard(r, actions::dismissRecap, Modifier.padding(horizontal = 8.dp, vertical = 4.dp)) }
            if (ui.error != null) Banner(ui.error, Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), kind = BadgeKind.Bad, icon = "alert-triangle")
            if (ui.notice != null) Banner(ui.notice, Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp), kind = BadgeKind.Good, icon = "check")
            Composer(
                ui.draft, actions,
                busy = ui.busy && !asleep, ended = c.exited && !asleep, canSend = ui.waking == null, stopArmed = ui.stopArmed,
                mode = c.permissionMode.ifEmpty { if (c.skipPermissions) "bypassPermissions" else "default" },
                model = c.model, stateWords = stateLine(c.state, c.exited, asleep, ui.waking != null), cost = c.totalCostUsd,
                commands = ChatAside.commands(c.slashCommands, ui.asideOk), pending = ui.pending, suggestion = c.suggestion, uploads = ui.uploads,
                scheduled = ui.schedule.items.size, scheduleOpen = ui.schedule.open, onSchedule = actions::schedule,
                enterSends = ui.enterSends, miniId = c.id, voice = ui.voice.takeIf { !asleep }, voiceLevels = ui.voiceLevels,
            )
        }
        if (ui.schedule.open && c.loaded) SchedulePanel(
            ui.schedule, actions,
            Modifier.align(Alignment.BottomCenter).padding(8.dp).heightIn(max = tall * 0.82f),
        )
        pathMenu?.let { p -> PathMenu(p, c.project.ifEmpty { ui.pane?.project.orEmpty() }, onOpen = { viewing = it }) { pathMenu = null } }
        viewing?.let { p -> FileViewDialog(p) { viewing = null } }
        linkMenu?.let { u -> if (u.startsWith("code:")) CodeMenu(u.removePrefix("code:")) { linkMenu = null } else LinkMenu(u) { linkMenu = null } }
        ui.sheet?.let { s ->
            // A gallery of the chat's pictures (the owner, 11 Nov): swipe to the next or the one before.
            if (s is ChatSheet.Picture) ImageViewer(
                s.media,
                onSave = { m -> actions.media(m.copy(kind = "file-image")); actions.sheet(null) },
                onClose = { actions.sheet(null) },
                gallery = remember(c.visible, c.id) { c.visible.filter { it.status == "done" }.flatMap { it.media(c.id) }.filter { it.kind == "image" && it.path != null } },
            )
            else if (s is ChatSheet.Video) VideoViewer(s.media, onSave = { actions.media(s.media.copy(kind = "file-video")) }, onClose = { actions.sheet(null) })
            else if (s is ChatSheet.Secrets) SheetOverlay({ actions.sheet(null) }) { secretsSheet() }
            else if (s is ChatSheet.Pull) SheetOverlay({ actions.sheet(null) }) { pullSheet() }
            else if (s is ChatSheet.Aside) AsideSheet(s, actions) { actions.sheet(null) }
            else if (s is ChatSheet.Menu) {
                // Outside a workbench pane the chat has its own text size (the pane's A−/A+ applies inside one).
                val ctx = LocalContext.current
                val text = if (LocalPane.current == null) ({ ChatTextSize.px(ctx) }) else null
                ChatMenuOverlay(ui.title, chatMenuRows(ui, actions, text, if (text != null) ({ px: Int -> ChatTextSize.set(ctx, px) }) else null, pillShown = chatPillShown())) { actions.sheet(null) }
            }
            else SheetOverlay({ actions.sheet(null) }) { ChatSheetContent(s, ui, actions, wide) }
        }
    }
    }
}

/**
 * A sleeping chat: the workbench's own sleeping view (ParkedBody: a still copy
 * of the conversation, Resume, and New session when there is one to leave),
 * built from the same live-state row. The copy is what this screen already
 * holds when it was open as the chat went to sleep, or else the server's
 * preview of the parked chat.
 */
@Composable
private fun SleepingChat(ui: ChatUi, actions: ChatActions) {
    val row = ui.pane ?: return
    val shown = ui.chat.visible
    ParkedBody(PaneView.ofPane(row), actions::wake, busy = ui.waking != null, busyMode = ui.waking ?: "resume", preview = {
        if (ui.chat.loaded && shown.isNotEmpty()) { if (it) ParkedChatPeek(shown) { actions.wake("resume") } else ParkedChatCopy(shown) } else ParkedChatPreview(row.id, peek = it) { actions.wake("resume") }
    })
}

/** The chat's docked panels (ui.panels.WithPanelDock) when [on]; just the content otherwise (screenshots of the chat alone). */
@Composable
private fun DockedPanels(on: Boolean, chatId: String, content: @Composable () -> Unit) {
    if (on) WithPanelDock(chatId) { content() } else content()
}

/**
 * The compact chat page's header (#cp-head, build spec 3.13), full screen and
 * in the bubble: 48 high, Back (in the bubble "Put the bubble away"), the
 * project's picture at 24 (or its letters), the title in 15 / 500 with the
 * pencil when the person named it, under it the state dot (Q4) and
 * "project · PC · state" in 12 --t2; then "…" only. Everything else (the
 * secrets, the PC's "Bring changes back", Open in Crundi) is a row of the "…"
 * sheet. A factory's chat has "Part of a factory · Open the live graph" under it.
 */
@Composable
private fun ChatHeader(ui: ChatUi, actions: ChatActions) {
    val c = ui.chat
    // The project's display name (chat-project-name), the alias on an older server: the letters and the sub line say it.
    val project = ui.pane?.projectName?.takeIf { it.isNotEmpty() } ?: c.project.ifEmpty { ui.pane?.project.orEmpty() }
    val head = chatHead(c.state, c.exited, ui.asleep, ui.waking != null)
    val run = (c.factory ?: ui.pane?.factory)?.runId?.takeIf { it.isNotEmpty() }
    DsTheme {
        Column(Modifier.fillMaxWidth().background(DsColors.Bg1)) {
            Row(
                Modifier.fillMaxWidth().statusBarsPadding().height(DsDimens.PhPhone).padding(horizontal = DsDimens.S1),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.PhGap),
            ) {
                DsIconButton("chevron-left", if (ui.isBubble) "Put the bubble away" else "Back", actions::back)
                DsProjectPicture(ui.projectIcon, dsProjectLetters(project.ifEmpty { ui.title }), DsPicSize.S24, Modifier.padding(start = DsDimens.S05))
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                        Text(
                            ui.title, style = DsType.PhTitlePhone, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false).semantics { heading() },
                        )
                        if (ui.titleMine) DsIcon("pencil", size = DsDimens.IconRow, tint = DsColors.T3, contentDescription = "You named this. Claude will not rename it.")
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.ConnGap)) {
                        // The live pulse only while it works (rule 2: nothing moves at rest).
                        head.dot?.let { DsStatusDot(it, live = head.live, label = if (head.word.isEmpty()) "Idle" else null) }
                        Text(chatSubLine(project, ui.runsOn, ui.pulling, head.word), style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                    }
                }
                // Wider than a phone the plan pill stands before "…" (the compact page's #cp-plan-slot, F334); a plan
                // to read opens it. On a phone "Planning" is the sheet's first line and the plan its "Show the plan".
                if (chatPillShown()) chatPlanState(ui)?.let { st -> DsPlanPill(st, { actions.sheet(ChatSheet.Plan) }) }
                DsIconButton("more", "More", { actions.sheet(ChatSheet.Menu) }, open = ui.sheet == ChatSheet.Menu)
            }
            Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
            if (run != null) FactoryLine { actions.openFactory(run) }
        }
    }
}

/** What the header says of a chat's state: the dot (Q4; none once it has exited), whether it pulses, and the word (none when idle). */
internal data class ChatHead(val dot: DsDotKind?, val live: Boolean, val word: String)

internal fun chatHead(state: AgentState, exited: Boolean, asleep: Boolean, waking: Boolean): ChatHead = when {
    waking -> ChatHead(DsDotKind.Parked, false, "Waking…")
    asleep -> ChatHead(DsDotKind.Parked, false, "Asleep")
    exited -> ChatHead(null, false, "Exited")
    state == AgentState.Working -> ChatHead(DsDotKind.Ok, true, "Working")
    state == AgentState.NeedsInput -> ChatHead(DsDotKind.Warn, false, "Needs input")
    state == AgentState.Waiting -> ChatHead(DsDotKind.Warn, false, "Waiting")
    else -> ChatHead(DsDotKind.Ok, false, "")
}

/** The header's second line (the web's #cp-proj): project, the PC ("on Studio PC", "PC offline", "bringing back from"), the state word. */
internal fun chatSubLine(project: String, pc: ChatPc?, pulling: Boolean, word: String): String {
    val onPc = pc?.let { (if (it.pulling || pulling) "bringing back from " else "on ") + it.name.ifEmpty { "a PC" } + if (it.online) "" else " · PC offline" }
    return listOfNotNull(project.ifEmpty { null }, onPc, word.ifEmpty { null }).joinToString(" · ").ifEmpty { "Idle" }
}

/**
 * What a failed chat action says: no live Claude is the idle line ([idle]); a route an older server does not have
 * (a 404 or 405 "Not found", e.g. Put away's park) says the server does not support it yet; else errorText.
 */
internal fun actError(e: Throwable, idle: () -> String): String =
    if (ChatSleep.noSession(e)) idle() else errorOrUnsupported(e)

/** The "…" sheet's rows for this chat (Q20), each only where it applies. */
internal fun chatMenuRows(
    ui: ChatUi, a: ChatActions, textPx: (() -> Int)? = null, setTextPx: ((Int) -> Unit)? = null,
    /** The header draws the plan pill (wider than a phone): then "Planning" needs no line in the sheet. */
    pillShown: Boolean = false,
): List<ChatMenuRow> = chatMenu(
    ui.pane, ui.isBubble,
    rename = { a.sheet(ChatSheet.Rename(ui.title)) },
    bubble = a::bubble, park = a::park,
    // Two taps in the sheet are the asking: no dialog after them.
    close = a::close,
    openInMain = a::openInMain,
    // The sheet asked for the second tap, so it stops at once: it never touches the composer's own armed Stop.
    stop = if (ui.busy && !ui.asleep) a::stopNow else null,
    secrets = if (ui.secretsOk) ({ a.sheet(ChatSheet.Secrets) }) else null,
    secretGrants = ui.secretGrants,
    aside = if (ui.asideOk && !ui.asleep) ({ a.sheet(ChatSheet.Aside()) }) else null,
    plan = if (ui.chat.plan?.text?.isNotBlank() == true) ({ a.sheet(ChatSheet.Plan) }) else null,
    letClaude = if (ui.titleOffer && ui.pane?.collaborator == null) a::letClaudeName else null,
    pull = if (ui.runsOn != null) a::pullChanges else null,
    putBubbleAway = if (ui.isBubble) a::back else null,
    // Outside a workbench pane the chat has its own text size (the pane's A−/A+ applies inside one).
    textPx = textPx,
    setTextPx = setTextPx,
    planInfo = chatPlanState(ui)?.takeIf { it == DsPlanStatus.Planning && !pillShown }?.said,
)

/** The chat's plan state for its pill (the compact page's planTagFor): the plan's own status, else the pane's, then plan mode. */
internal fun chatPlanState(ui: ChatUi): DsPlanStatus? =
    dsPlanStatus(ui.chat.plan?.status?.ifEmpty { null } ?: ui.pane?.planStatus, ui.chat.permissionMode.ifEmpty { ui.pane?.permissionMode.orEmpty() })

/** Wider than a phone the chat's header draws the plan pill (the compact page's from 641, F334). */
@Composable
internal fun chatPillShown(): Boolean = LocalConfiguration.current.screenWidthDp > DsDimens.PhoneMaxWidth.value

/** The plan's state in words, under the sheet's title. */
private fun planWords(status: String?): String? = when (status) {
    "proposed" -> "Awaiting your approval"
    "executing" -> "Approved, being carried out"
    "rejected" -> "Sent back for revision"
    else -> null
}

/** "Part of a factory · Open the live graph" (the web's #cp-factory): a row under the header, 36 high. */
@Composable
private fun FactoryLine(onOpen: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    Row(
        Modifier.fillMaxWidth()
            .background(if (pressed) DsColors.Bg2 else Color.Transparent)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClickLabel = "Open the live graph", onClick = onOpen)
            .heightIn(min = DsDimens.CpFactoryH)
            .padding(horizontal = DsDimens.S3, vertical = DsDimens.S1),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon("factory", size = DsDimens.IconRow, tint = DsColors.T3)
        Text(
            buildAnnotatedString {
                append("Part of a factory · ")
                withStyle(SpanStyle(color = DsColors.T1, fontWeight = FontWeight.Medium)) { append("Open the live graph") }
            },
            style = DsType.Desc, maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
    }
    Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
}

/**
 * A chat whose Claude runs on a PC (the web's term-pc-tag): "on <PC>", "PC
 * offline" while it is away (what is sent waits for it), the branch its
 * changes last landed on, and "Bring changes back".
 */
@Composable
internal fun PcBar(pc: ChatPc, pulling: Boolean, onPull: () -> Unit, sheet: Boolean = false) {
    // With the sheet ("pc-pull"), a pull under way on the server shows here
    // whoever started it, and the button stays live: it opens the bar.
    val busy = pulling || (sheet && pc.pulling)
    val tint = if (pc.online) CrundiColors.Green else CrundiColors.TextMuted
    val pill = RoundedCornerShape(99.dp)
    Column(Modifier.fillMaxWidth().background(CrundiColors.BgSecondary)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                Modifier.weight(1f, fill = false).clip(pill).border(Dimens.Hairline, if (pc.online) CrundiColors.Green else CrundiColors.Border, pill).padding(horizontal = 8.dp, vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                CrundiIcon("hard-drive", size = 12.dp, tint = tint)
                Text(pc.badge, style = CrundiType.Small.copy(fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = tint), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (pc.branch.isNotEmpty()) Row(Modifier.weight(1f, fill = false), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                CrundiIcon("git-branch", size = 12.dp, tint = CrundiColors.TextMuted)
                Text(pc.branch, style = CrundiType.Small.copy(fontSize = 11.sp, color = CrundiColors.TextSecondary), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Box(Modifier.weight(1f))
            Row(
                Modifier.clip(Dimens.ShapeSm).border(Dimens.Hairline, CrundiColors.Border, Dimens.ShapeSm)
                    .clickable(enabled = sheet || !pulling, onClickLabel = if (sheet && busy) "See how far it is" else "Bring changes back", onClick = onPull).padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                if (busy) Spinner(10.dp) else CrundiIcon("download", size = 13.dp, tint = CrundiColors.AccentHover)
                Text(if (sheet && busy) "Bringing back" else "Bring changes back", style = CrundiType.Small.copy(fontSize = 11.sp, color = if (busy && !sheet) CrundiColors.TextMuted else CrundiColors.TextPrimary), maxLines = 1)
            }
        }
        Box(Modifier.fillMaxWidth().height(Dimens.Hairline).background(CrundiColors.BorderSubtle))
    }
}

/** The suggested next message (.cc-sug-row): "Suggested, tap to send", then a dashed bubble; a tap sends it, the x drops it. */
@Composable
private fun SuggestionBubble(text: String, onSend: () -> Unit, onDismiss: () -> Unit, mini: Modifier = Modifier) {
    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text("Suggested, tap to send", style = ChatType.Small.copy(fontSize = 10.5.sp, color = CrundiColors.TextMuted),
            modifier = Modifier.padding(end = 4.dp).clip(RoundedCornerShape(4.dp)).background(CrundiColors.BgPrimary).padding(horizontal = 4.dp))
        val shape = RoundedCornerShape(topStart = 12.dp, topEnd = 12.dp, bottomEnd = 3.dp, bottomStart = 12.dp)
        // The text and its x side by side, centred: the x sat in a box taller
        // than a line, so the bubble had an empty band under the words.
        Row(
            mini.shadow(6.dp, shape).clip(shape).background(CrundiColors.BgSecondary)
                .dashedBorder(CrundiColors.Accent.copy(alpha = 0.55f), 12.dp, 1.dp, 4f)
                .clickable(onClickLabel = "Send it", onClick = onSend).padding(start = 11.dp, top = 5.dp, bottom = 5.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(text, style = ChatType.Small.copy(color = CrundiColors.TextSecondary), modifier = Modifier.weight(1f, fill = false))
            Box(Modifier.padding(start = 4.dp).size(22.dp).clip(RoundedCornerShape(6.dp)).clickable(onClickLabel = "Dismiss suggestion", onClick = onDismiss), contentAlignment = Alignment.Center) {
                CrundiIcon("x", size = 12.dp, tint = CrundiColors.TextMuted)
            }
        }
    }
}

/** One of the floating pills over the log (.cc-agbadge): icon, count, a spinner while any runs, else a green dot. */
@Composable
private fun AgentBadge(icon: String, list: List<ChatAgent>, one: String, many: String, onClick: () -> Unit) {
    if (list.isEmpty()) return
    val running = list.count { it.running }
    val shape = RoundedCornerShape(99.dp)
    Row(
        Modifier.heightIn(min = 32.dp).shadow(6.dp, shape).clip(shape).background(CrundiColors.BgSecondary).border(Dimens.Hairline, CrundiColors.Border, shape)
            .clickable(onClickLabel = "${list.size} " + (if (list.size == 1) one else many) + if (running > 0) ", $running running" else ", all finished", onClick = onClick)
            .padding(start = 9.dp, end = 11.dp, top = 4.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        CrundiIcon(icon, size = 15.dp, tint = if (running > 0) CrundiColors.AccentHover else CrundiColors.TextSecondary)
        Text("${list.size}", style = CrundiType.Code.copy(fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = CrundiColors.TextPrimary))
        if (running > 0) Spinner(10.dp) else Dot(CrundiColors.Green)
    }
}

/** A sheet drawn over the screen (in the window, so screenshots see it). */
@Composable
fun SheetOverlay(onDismiss: () -> Unit, content: @Composable () -> Unit) {
    Box(
        // Above the keyboard: a sheet with PIN boxes keeps its buttons in view while typing.
        Modifier.fillMaxSize().background(CrundiColors.Scrim).clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onDismiss).imePadding().padding(16.dp),
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}) { content() }
    }
}

@Composable
private fun ChatSheetContent(s: ChatSheet, ui: ChatUi, a: ChatActions, wide: Boolean = false) {
    val close = { a.sheet(null) }
    when (s) {
        // Drawn as the design system's sheet (ChatMenuOverlay), never here.
        ChatSheet.Menu -> {}
        ChatSheet.Plan -> SheetCard("Plan", close) {
            val plan = ui.chat.plan
            planWords(plan?.status?.ifEmpty { null } ?: ui.pane?.planStatus)?.let { Text(it, style = DsType.Meta, modifier = Modifier.padding(horizontal = DsDimens.S2)) }
            if (plan == null || plan.text.isBlank()) Text("There is no plan in this chat yet.", style = DsType.Desc, modifier = Modifier.padding(DsDimens.S2))
            else LazyColumn(Modifier.heightIn(max = DsDimens.ChatSheetListMaxH).padding(DsDimens.S2)) {
                item(key = "plan") { ChatEntryView(ChatEntry("plan", "assistant-text", text = plan.text), ui.chat.id, ui.open, a) }
            }
        }
        ChatSheet.Mode -> SheetCard("Permission mode", close) {
            val cur = ui.chat.permissionMode.ifEmpty { "default" }
            val modes = if (cur == "bypassPermissions") PERM_MODES + BYPASS_MODE else PERM_MODES
            for (m in modes) OptionRow(m.icon, m.name, m.desc, m.color, on = m.key == cur, enabled = m.key != "bypassPermissions") { a.setMode(m.key); close() }
        }
        ChatSheet.Model -> SheetCard("Model", close) {
            val cur = ui.chat.model
            for ((k, l) in MODELS.drop(1)) OptionRow("zap", l, when (k) {
                "opus" -> "The most capable, for hard and long work."
                "sonnet" -> "Fast and strong, for most work."
                else -> "The quickest, for small things."
            }, CrundiColors.AccentHover, on = cur.contains(k)) { a.setModel(k); close() }
            if (cur.isNotEmpty()) Text("Now: $cur", style = CrundiType.Meta, modifier = Modifier.padding(10.dp))
        }
        is ChatSheet.Rename -> RenameCard(
            "chat", s.value, { a.sheet(ChatSheet.Rename(it)) }, onSave = { a.rename(s.value); close() }, onDismiss = close,
            onLetClaude = if (ui.titleOffer) ({ close(); a.letClaudeName() }) else null,
        )
        ChatSheet.Close -> DialogCard(
            "Close chat", message = "Its Claude ends now. The conversation stays on the server and can be resumed from a new chat.",
            confirm = "Close chat", danger = true, onConfirm = { close(); a.close() }, onDismiss = close,
        )
        is ChatSheet.Agents -> SheetCard(if (s.kind == "task") "Background commands" else "Agents", close) {
            val agents = ui.chat.agents.values.filter { !it.dismissed && (it.kind == "task") == (s.kind == "task") }
            if (agents.isEmpty()) Text(if (s.kind == "task") "No background commands in this chat." else "No agents in this chat.", style = CrundiType.Small, modifier = Modifier.padding(10.dp))
            Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState())) {
                for (ag in agents) Row(
                    Modifier.fillMaxWidth().clickable { a.sheet(ChatSheet.Agent(ag.toolUseId)) }.padding(horizontal = 8.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(9.dp),
                ) {
                    if (ag.running) Spinner(10.dp) else Dot(if (ag.status == "failed") CrundiColors.Red else CrundiColors.Green)
                    Column(Modifier.weight(1f)) {
                        Text(ag.description.ifEmpty { ag.subagentType.ifEmpty { "Agent" } }, style = CrundiType.Body.copy(color = if (ag.running) CrundiColors.TextPrimary else CrundiColors.TextSecondary), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(listOfNotNull(ag.subagentType.takeIf { it.isNotEmpty() }, ag.doing.ifEmpty { ag.status }.takeIf { it.isNotEmpty() }, "${ag.count} steps").joinToString(" · "), style = CrundiType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    CrundiIcon("chevron-right", size = 14.dp, tint = CrundiColors.TextMuted)
                }
            }
            if (agents.any { !it.running }) Row(Modifier.fillMaxWidth().padding(6.dp), horizontalArrangement = Arrangement.End) {
                CrundiButton("Dismiss finished", { a.dismissAgents(); close() }, kind = ButtonKind.Ghost)
            }
        }
        is ChatSheet.Agent -> {
            val ag = ui.chat.agents[s.toolUseId]
            SheetCard(ag?.description?.ifEmpty { null } ?: ag?.subagentType ?: "Agent", close) {
                if (ag == null) { Text("This agent has gone.", style = CrundiType.Small, modifier = Modifier.padding(10.dp)); return@SheetCard }
                Text(listOfNotNull(ag.subagentType.ifEmpty { null }, ag.status.ifEmpty { null }, ag.doing.ifEmpty { null }).joinToString(" · "), style = CrundiType.Meta, modifier = Modifier.padding(horizontal = 8.dp))
                LazyColumn(Modifier.heightIn(max = DsDimens.ChatSheetListMaxH).padding(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (ag.prompt.isNotEmpty()) item { ChatEntryView(ChatEntry("prompt", "user", text = truncate(ag.prompt, 1200)), ui.chat.id, ui.open, a) }
                    items(ag.messages, key = { "ag-" + it.id }) { e -> ChatEntryView(e, ui.chat.id, ui.open, a) }
                    if (ag.summary.isNotEmpty()) item { ChatEntryView(ChatEntry("summary", "assistant-text", text = ag.summary), ui.chat.id, ui.open, a) }
                }
            }
        }
        is ChatSheet.Video -> {}
        ChatSheet.Secrets -> {}
        ChatSheet.Pull -> {}
        is ChatSheet.Aside -> {}
        is ChatSheet.Picture -> Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val img = rememberServerImage(s.media.path, 2048)
            if (img != null) Image(img, contentDescription = s.media.caption.ifEmpty { "Image" }, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxWidth())
            else CrundiIcon("image", size = 40.dp, tint = CrundiColors.TextMuted)
            if (s.media.caption.isNotEmpty()) Text(s.media.caption, style = CrundiType.Small.copy(color = CrundiColors.TextPrimary))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CrundiButton("Save to Downloads", { a.media(s.media.copy(kind = "file-image")); close() }, icon = "download")
                CrundiButton("Close", close)
            }
        }
    }
}

@Composable
private fun OptionRow(icon: String, name: String, desc: String, tint: Color, on: Boolean, enabled: Boolean = true, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp)
            .background(if (on) CrundiColors.AccentDim else Color.Transparent, Dimens.ShapeSm)
            .clickable(enabled = enabled, onClick = onClick).padding(10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(32.dp).background(CrundiColors.BgPrimary, Dimens.ShapeSm), contentAlignment = Alignment.Center) { CrundiIcon(icon, size = 16.dp, tint = tint) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(name, style = CrundiType.Body.copy(fontWeight = FontWeight.SemiBold))
            Text(desc, style = CrundiType.Small.copy(fontSize = CrundiType.Meta.fontSize, lineHeight = CrundiType.Meta.lineHeight))
        }
        if (on) CrundiIcon("check", size = 16.dp, tint = CrundiColors.AccentHover)
    }
}

// ─── The route ───

/**
 * One chat, live. The same composable is the main window's chat screen and
 * the whole of a bubble (ChatActivity, `LocalHost.current.isBubble`): in a
 * bubble the back arrow closes the bubble and a menu item opens the chat in the app.
 */
@Composable
fun ChatRoute(chatId: String) {
    val host = LocalHost.current
    // The chat it is now. Woken from sleep, a chat can come back under another
    // id (the server reuses the id only while it is free): the screen then
    // follows it there, with what was in the box and any error carried over.
    var now by remember(chatId) { mutableStateOf(chatId to ChatCarry()) }
    key(now.first) {
        ChatRouteAt(now.first, now.second) { to, carry ->
            if (to != now.first) { host.chatMoved(now.first, to); now = to to carry }
        }
    }
}

/** The route's state, with every change of the box's text kept in [ChatDrafts] the moment it is made. */
private class DraftKept(private val state: MutableState<ChatUi>, private val composer: ChatDrafts.Composer) {
    operator fun getValue(thisRef: Any?, property: KProperty<*>): ChatUi = state.value
    operator fun setValue(thisRef: Any?, property: KProperty<*>, value: ChatUi) {
        if (value.draft != state.value.draft) composer.save(value.draft)
        state.value = value
    }
}

/** What goes with a chat to its new id after waking: the box, and why the message did not go. */
internal data class ChatCarry(val draft: String = "", val error: String? = null)

@Composable
private fun ChatRouteAt(chatId: String, carry: ChatCarry, onMoved: (String, ChatCarry) -> Unit) {
    val host = LocalHost.current
    val nav = LocalNavigator.current
    val api = LocalAppServices.current.api
    val ctx = LocalContext.current
    ChatOnScreenEffect(chatId, host)
    // When the socket last said anything for this chat (the watchdog below).
    val heardAt = remember(chatId) { longArrayOf(System.currentTimeMillis()) }
    val chat by remember(chatId) { api.chat(chatId).onEach { heardAt[0] = System.currentTimeMillis() } }.collectAsState(ChatState(chatId))
    val server by api.events.state.collectAsState(initial = api.events.lastState)
    val services = LocalAppServices.current
    val shellData by services.shell.state.collectAsStateWithLifecycle()
    val prefs = remember { ctx.getSharedPreferences("crundi_chat", Context.MODE_PRIVATE) }
    val inPane = LocalPane.current != null
    // The box's text is kept as it changes (ChatDrafts), so it survives the
    // chat being closed, the bubble folded or the app killed. Every change of
    // ui.draft goes through [DraftKept], wherever it comes from.
    val drafts = remember(api) { ChatDrafts.of(ctx, runCatching { URI(api.transport.baseUrl).host }.getOrNull().orEmpty()) }
    val composer = remember(chatId) { drafts.Composer(chatId) }
    val uiState = remember(chatId) {
        val start = carry.draft.ifEmpty { composer.load() }
        if (carry.draft.isNotEmpty()) composer.save(carry.draft)
        mutableStateOf(ChatUi(ChatState(chatId), isBubble = host.isBubble, enterSends = prefs.getString("enter", "send") != "newline", draft = start, error = carry.error))
    }
    val kept = remember(chatId) { DraftKept(uiState, composer) }
    var ui by kept
    DisposableEffect(chatId) { onDispose { composer.release() } }
    val scope = rememberCoroutineScope()
    val paneRow = server?.terminals?.firstOrNull { it.id == chatId }
    // The row as the state has it at this moment, for code that runs later than this composition.
    fun paneRowNow() = api.events.lastState?.terminals?.firstOrNull { it.id == chatId }
    val project = chat.project.ifEmpty { paneRow?.project.orEmpty() }
    // Secrets pre-authorised for this chat: an owner's own chat, on a server that offers it.
    val secretsOk = ChatSecretPreauth.supported(shellData.capabilities) && server?.role != "collaborator" && paneRow?.collaborator == null
    val grants = rememberChatGrants(api, chatId, secretsOk)
    // Claude Code's own summaries (ChatSummaries.kt), on a server that makes them.
    val recapOk = ChatRecaps.supported(shellData.capabilities)
    // "Bring changes back" with the look first, progress and Cancel: a server that lists it; else the one-request way.
    val pullOk = WorkersApi.pullSupported(shellData.capabilities)
    val pullOpen = rememberPcPullOpen()
    val asideOk = ChatAside.supported(shellData.capabilities)
    LaunchedEffect(chatId, asideOk) {
        if (asideOk) ChatAsideBus.opens.collect { if (it == chatId) ui = ui.copy(sheet = ChatSheet.Aside()) }
    }
    // Asked for from outside the chat's own header (a workbench pane's menu).
    LaunchedEffect(chatId, secretsOk) {
        if (secretsOk) ChatSecretsBus.opens.collect { if (it == chatId) ui = ui.copy(sheet = ChatSheet.Secrets) }
    }
    // The workbench pane's plan pill and its "Show the plan" row: the same Plan sheet the bubble's menu opens.
    LaunchedEffect(chatId) {
        ChatPlanBus.opens.collect { if (it == chatId) ui = ui.copy(sheet = ChatSheet.Plan) }
    }
    // Voice mode (ChatVoice): on a server with chat voice and its voice assistant set up, in the owner's own chat.
    val voiceCollab = server?.role == "collaborator" || paneRow?.collaborator != null
    val voiceSupported = ChatVoice.supported(shellData.capabilities, voiceCollab)
    var voiceSettings by remember(chatId) { mutableStateOf<VoiceSettings?>(null) }
    LaunchedEffect(chatId, voiceSupported) {
        if (voiceSupported && voiceSettings == null) voiceSettings = runCatching { api.voice.settings() }.getOrNull()
    }
    val voiceShown = ChatVoice.shown(shellData.capabilities, voiceCollab, voiceSettings?.deepgramKeySet)
    // What a voice session sends goes the way a typed message does (sendText, below).
    val sendSpoken = remember(chatId) { arrayOf<(String) -> Unit>({}) }
    val voiceSession = remember(chatId) { ChatVoiceSession(ctx, api.voice) { sendSpoken[0](it) } }
    DisposableEffect(voiceSession) { onDispose { voiceSession.close() } }
    LaunchedEffect(voiceSettings) { voiceSession.configure(voiceSettings, VoiceApi.TTS_STREAM in shellData.capabilities) }
    val voiceUi by voiceSession.ui.collectAsState()
    // Leaving the chat, or the app going behind another, ends voice mode.
    val voiceLifecycle = LocalLifecycleOwner.current
    DisposableEffect(voiceLifecycle, voiceSession) {
        val owner = voiceLifecycle
        // Behind Cru's own screen it pauses and goes on when back; behind anything else it ends (ChatVoice.handover).
        val obs = LifecycleEventObserver { _, e ->
            if (e == Lifecycle.Event.ON_STOP) voiceSession.foreground(false)
            if (e == Lifecycle.Event.ON_START) voiceSession.foreground(true)
        }
        owner.lifecycle.addObserver(obs)
        onDispose { owner.lifecycle.removeObserver(obs) }
    }
    if (!voiceShown && voiceUi.lit) LaunchedEffect(Unit) { voiceSession.stop() }
    // Claude's speak tool: played in voice mode, or soon after a push-to-talk message; the rest are passed over.
    val voiceSeen = remember(chatId) { HashSet<String>() }
    LaunchedEffect(chat.voiceSays) {
        for (say in ChatVoice.fresh(chat.voiceSays, voiceSeen)) {
            voiceSeen += say.id
            if (voiceShown && ChatVoice.plays(voiceUi.mode == ChatVoiceUi.Mode.On, voiceSession.lastPushToTalkAt, System.currentTimeMillis())) voiceSession.say(say.text)
        }
    }
    val askMic = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) voiceSession.toggle() else voiceSession.note("Voice input needs the microphone. Allow it in the phone's settings to use it.")
    }
    fun micAllowed() = ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    val view = ui.copy(chat = chat, pane = paneRow, inPane = inPane, projectIcon = shellData.projects.firstOrNull { it.alias == project }?.icon, panelDock = true, secretsOk = secretsOk, pullOk = pullOk, titleMine = TitleBy.marked(paneRow), titleOffer = TitleBy.offered(paneRow), secretGrants = ChatSecretPreauth.active(grants, System.currentTimeMillis()).size, recapOk = recapOk, asideOk = asideOk, voice = voiceUi.takeIf { voiceShown }, voiceLevels = voiceSession.levels)
    // A new chat (or one back under a new id) with nothing of its own takes the project's draft, unless another open chat has it.
    LaunchedEffect(project) { composer.attach(project, ui.draft)?.let { ui = ui.copy(draft = it) } }

    // The clock's list: loaded with the chat, again when a turn ends (turn-end
    // items go then), and every minute while the chat is on screen.
    suspend fun loadSchedule() {
        if (project.isEmpty()) return
        try {
            val r = api.chats.scheduled(project)
            ui = ui.copy(schedule = ui.schedule.copy(items = r.items, limitWarmup = r.limitWarmup, loaded = true, loadFailed = false))
        } catch (e: Exception) {
            ui = ui.copy(schedule = ui.schedule.copy(loaded = true, loadFailed = true))
        }
    }
    LaunchedEffect(project, chat.state) {
        while (true) { loadSchedule(); delay(60_000) }
    }

    // Mid-turn sends leave once the turn ends or the server lists them.
    // Also the moment Claude takes one: it shows in the log as your message,
    // which happened mid-turn too, and the card stayed until the turn ended.
    LaunchedEffect(chat.state, chat.pendingInjections, chat.messages.size) {
        if (chat.state != AgentState.Working) { ui = ui.copy(localPending = emptyList(), localSentAt = emptyMap()); return@LaunchedEffect }
        if (ui.localPending.isEmpty()) return@LaunchedEffect
        val left = ui.localPending.filter { p ->
            // By id, not position: a long chat keeps only its newest entries, so the
            // log's length stops growing and a position never moves past the send.
            val seen = ui.localSentAt[p.text] ?: return@filter true
            chat.messages.none { m -> m.kind == "user" && m.text.trim() == p.text.trim() && m.id !in seen }
        }
        if (left.size != ui.localPending.size) ui = ui.copy(localPending = left, localSentAt = ui.localSentAt.filterKeys { k -> left.any { it.text == k } })
    }
    LaunchedEffect(ui.notice) { if (ui.notice != null) { delay(3500); ui = ui.copy(notice = null) } }

    // Catching up with the server. A bubble folded away, or the app behind
    // another, is not running, and a reply can end meanwhile: each time the
    // chat is back in front it asks for its history again (as a reconnect
    // does), which replaces what it has. And while it is in front, a turn
    // the screen still shows working when the server's list says it is not,
    // or one with nothing at all for a long while, is caught up the same way
    // (ChatWatchdog). The header, the status line and Send then follow.
    val shownState by rememberUpdatedState(chat.state)
    val serverState by rememberUpdatedState(paneRow?.state)
    val shownStreaming by rememberUpdatedState(chat.messages.takeLast(6).any { it.streaming })
    val inspecting = LocalInspectionMode.current
    val lifecycle = LocalLifecycleOwner.current
    LaunchedEffect(chatId, lifecycle) {
        if (inspecting) return@LaunchedEffect
        var first = true
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            if (!first) api.resyncChat(chatId)
            first = false
            val dog = ChatWatchdog()
            while (true) {
                delay(2_000)
                if (dog.check(shownState, serverState, System.currentTimeMillis(), heardAt[0], shownStreaming)) api.resyncChat(chatId)
            }
        }
    }

    // Waking a sleeping chat (ChatSleep): resume it, wait until the live
    // state lists it as running again and its stream is caught up (its
    // Claude was closed, and the server dropped this screen's listener with
    // it), and only then send. The text stays in the box until it has gone.
    val wakeServer = remember(chatId) {
        object : ChatSleep.Server {
            override suspend fun resume(id: String, mode: String) = api.terminals.resume(id, mode)
            override suspend fun awaitUp(id: String, timeoutMs: Long): Boolean {
                val up = withTimeoutOrNull(timeoutMs) { api.events.state.first { ChatSleep.up(it?.terminals, id) } } != null
                if (up) api.resyncChat(id)
                return up
            }
            override suspend fun send(id: String, text: String) = api.chats.send(id, text)
        }
    }
    fun wakeChat(mode: String, text: String?, known: Boolean) {
        if (ui.waking != null) return
        ui = ui.copy(waking = mode, error = null, stopArmed = false)
        scope.launch {
            val r = try { ChatSleep.wake(wakeServer, chatId, text, mode, known) } finally { ui = ui.copy(waking = null) }
            // The box is cleared only once the message is really sent, and only of that message.
            if (r is ChatSleep.Outcome.Sent) ui = ui.copy(
                draft = if (ui.draft.trim() == text) "" else ui.draft, sentSeq = ui.sentSeq + 1,
                retiredSuggestion = chat.suggestion?.let { it.uuid.ifEmpty { it.text } } ?: ui.retiredSuggestion,
                retiredRecap = chat.recap?.key ?: ui.retiredRecap,
            )
            if (r is ChatSleep.Outcome.Failed) ui = ui.copy(error = r.message)
            if (r.id != chatId) { composer.forget(); onMoved(r.id, ChatCarry(ui.draft, ui.error)) }
        }
    }

    fun act(entry: String? = null, block: suspend () -> Unit) = scope.launch {
        ui = ui.copy(error = null, busyEntries = if (entry != null) ui.busyEntries + entry else ui.busyEntries)
        try { block() } catch (e: Exception) { ui = ui.copy(error = actError(e) { ChatSleep.idleError(paneRowNow()) }) }
        if (entry != null) ui = ui.copy(busyEntries = ui.busyEntries - entry)
    }

    // Uploads attachments (picked, or pasted from the keyboard) and puts their paths in the draft.
    val uploadUris: (List<Uri>) -> Unit = uploadUris@{ uris ->
        if (uris.isEmpty() || project.isEmpty()) return@uploadUris
        scope.launch {
            for (u in uris) {
                val (name, size) = withContext(Dispatchers.IO) { nameAndSize(ctx, u) }
                ui = ui.copy(uploads = ui.uploads + UploadUi(name, 0f))
                try {
                    val att = api.chats.attach(project, name, size, progress = { sent, total ->
                        val f = if (total > 0) sent.toFloat() / total else 0f
                        ui = ui.copy(uploads = ui.uploads.map { if (it.name == name) it.copy(fraction = f) else it })
                    }) { ctx.contentResolver.openInputStream(u) ?: throw FileNotFoundException(name) }
                    ui = ui.copy(draft = (ui.draft.trimEnd() + (if (ui.draft.isBlank()) "" else " ") + att.path + " "))
                } catch (e: Exception) {
                    ui = ui.copy(error = "Could not upload $name: " + errorText(e))
                }
                ui = ui.copy(uploads = ui.uploads.filter { it.name != name })
            }
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        Pickers.active = false
        uploadUris(uris)
    }

    /**
     * A message to the chat, the way Send sends one: [fromBox] when it is the
     * box's text (cleared now, put back if it does not go); a spoken one
     * (ChatVoice) leaves the box alone, and if it does not go it is put in
     * the box, so nothing said is lost.
     */
    fun sendText(text: String, fromBox: Boolean) {
        if (text.isEmpty() || ui.waking != null) { if (!fromBox && text.isNotEmpty()) ui = ui.copy(draft = (ui.draft.trimEnd() + "\n" + text).trim()); return }
        // Asleep: wake it, then send. The text stays in the box meanwhile.
        if (ChatSleep.asleep(paneRowNow())) {
            // Spoken: in the box meanwhile when it is empty (cleared once it has gone), else it goes as it is.
            if (!fromBox && ui.draft.isBlank()) ui = ui.copy(draft = text)
            wakeChat("resume", text, known = true); return
        }
        val wasBusy = ui.copy(chat = chat).busy
        // Taken before the send: Claude can read it before the send has even answered.
        val seenBefore = chat.messages.filter { it.kind == "user" && it.text.trim() == text.trim() }.mapTo(HashSet()) { it.id }
        // The recap goes as a message does (the server clears it too, and says so a moment later).
        ui = ui.copy(draft = if (fromBox) "" else ui.draft, stopArmed = false, sentSeq = ui.sentSeq + 1, retiredSuggestion = chat.suggestion?.let { it.uuid.ifEmpty { it.text } } ?: ui.retiredSuggestion, retiredRecap = chat.recap?.key ?: ui.retiredRecap)
        scope.launch {
            try {
                val r = api.chats.send(chatId, text)
                if (r.injected || wasBusy) ui = ui.copy(
                    localPending = ui.localPending + PendingInjection(text, r.uuid, if (r.uuid.isNotEmpty()) "queued" else "sent"),
                    localSentAt = ui.localSentAt + (text to seenBefore),
                )
            } catch (e: Exception) {
                ui = ui.copy(draft = if (fromBox) text else (ui.draft.trimEnd() + "\n" + text).trim())
                // Put to sleep a moment ago (the state has not said so yet), or
                // gone: never the server's raw "No session". Wake it and try again.
                if (ChatSleep.noSession(e)) wakeChat("resume", text, known = ChatSleep.asleep(paneRowNow()))
                else ui = ui.copy(error = "The message did not go: " + errorText(e))
            }
        }
    }
    sendSpoken[0] = { sendText(it, fromBox = false) }

    ChatScreen(view, object : ChatActions {
        override fun pasteImages(uris: List<Uri>) = uploadUris(uris)
        override fun back() { if (host.isBubble) host.close() else nav.back() }
        override fun sheet(s: ChatSheet?) { ui = ui.copy(sheet = s) }
        override fun toggle(id: String) { ui = ui.copy(open = if (id in ui.open) ui.open - id else ui.open + id) }
        override fun draft(text: String) { ui = ui.copy(draft = text) }
        override fun send() {
            val text = ui.draft.trim()
            if (text.isEmpty() || ui.waking != null) return
            // "/btw ..." is a question on the side, as in Claude Code, not a message (a server without them gets it as typed).
            ChatAside.question(text, view.asideOk)?.let { q ->
                ui = ui.copy(draft = "")
                if (q.isEmpty()) ui = ui.copy(sheet = ChatSheet.Aside()) else askAside(q)
                return
            }
            sendText(text, fromBox = true)
        }
        override fun voicePress() { if (micAllowed()) voiceSession.press() else askMic.launch(android.Manifest.permission.RECORD_AUDIO) }
        override fun voiceHold() = voiceSession.hold()
        // A tap on the mic in voice mode with nothing heard yet sends what is typed, if anything.
        override fun voiceRelease(heldMs: Long, overCancel: Boolean) { if (!voiceSession.release(heldMs, overCancel) && ui.draft.isNotBlank()) send() }
        override fun voiceDrag(progress: Float) = voiceSession.drag(progress)
        override fun voiceSendNow() { if (!voiceSession.sendNow() && ui.draft.isNotBlank()) send() }
        override fun voiceCancel() = voiceSession.cancel()
        override fun voiceOff() = voiceSession.stop()
        override fun voiceSwitch(yes: Boolean) = voiceSession.switchAnswer(yes)
        override fun voiceToggle() { if (micAllowed()) voiceSession.toggle() else askMic.launch(android.Manifest.permission.RECORD_AUDIO) }
        override fun wake(mode: String) = wakeChat(mode, null, known = true)
        override fun stop() {
            if (!ui.stopArmed) {
                ui = ui.copy(stopArmed = true)
                scope.launch { delay(3000); ui = ui.copy(stopArmed = false) }
                return
            }
            stopNow()
        }
        override fun stopNow() {
            ui = ui.copy(stopArmed = false)
            act { api.chats.stop(chatId) }
        }
        override fun attach() { Pickers.active = true; picker.launch("*/*") }
        override fun toggleEnter() {
            val sends = !ui.enterSends
            prefs.edit().putString("enter", if (sends) "send" else "newline").apply()
            ui = ui.copy(enterSends = sends)
        }
        override fun schedule() {
            if (ui.schedule.open) { scheduleClose(); return }
            // Opens with what is in the box already copied in: write it, then decide it goes later.
            ui = ui.copy(schedule = ui.schedule.copy(open = true, text = ui.draft, note = null, at = ScheduleUi.soonest()))
            scope.launch { loadSchedule() }
        }
        override fun scheduleClose() { ui = ui.copy(schedule = ui.schedule.copy(open = false, note = null)) }
        override fun scheduleText(text: String) { ui = ui.copy(schedule = ui.schedule.copy(text = text.take(20_000), note = null)) }
        override fun scheduleTrigger(trigger: String) {
            if (trigger == "limit-reset" && !ui.schedule.limitWarmup) {
                ui = ui.copy(schedule = ui.schedule.copy(note = "Turn on the limit warmer in Settings to use this: it is what notices the window rolling over."))
                return
            }
            ui = ui.copy(schedule = ui.schedule.copy(trigger = trigger, note = null))
        }
        override fun schedulePickTime() {
            val cal = Calendar.getInstance().apply { timeInMillis = ui.schedule.at }
            DatePickerDialog(ctx, { _, y, m, day ->
                TimePickerDialog(ctx, { _, h, min ->
                    val c2 = Calendar.getInstance().apply { set(y, m, day, h, min, 0); set(Calendar.MILLISECOND, 0) }
                    ui = ui.copy(schedule = ui.schedule.copy(at = c2.timeInMillis, note = null))
                }, cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE), DateFormat.is24HourFormat(ctx)).show()
            }, cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH)).apply {
                datePicker.minDate = System.currentTimeMillis() - 60_000
            }.show()
        }
        override fun scheduleSave() {
            val sc = ui.schedule
            val text = sc.text.trim()
            if (text.isEmpty()) { ui = ui.copy(schedule = sc.copy(note = "Write a message first.")); return }
            if (project.isEmpty()) { ui = ui.copy(schedule = sc.copy(note = "This chat has no project to schedule for.")); return }
            if (sc.trigger == "time" && sc.at <= System.currentTimeMillis()) { ui = ui.copy(schedule = sc.copy(note = "Pick a time that has not passed yet.")); return }
            ui = ui.copy(schedule = sc.copy(saving = true, note = null))
            scope.launch {
                try {
                    api.chats.schedule(project, text, sc.trigger, if (sc.trigger == "time") Instant.ofEpochMilli(sc.at).toString() else null)
                    // Queued now, so the box it came from is cleared: leaving it invites sending it twice.
                    if (ui.draft.trim() == text) ui = ui.copy(draft = "")
                    ui = ui.copy(schedule = ui.schedule.copy(text = "", saving = false, note = null))
                    loadSchedule()
                } catch (e: Exception) {
                    ui = ui.copy(schedule = ui.schedule.copy(saving = false, note = "Could not schedule that: " + errorText(e)))
                }
            }
        }
        override fun scheduleCancel(item: ChatScheduleItem) {
            ui = ui.copy(schedule = ui.schedule.copy(items = ui.schedule.items.filter { it.id != item.id }))
            scope.launch {
                try { api.chats.unschedule(item.id) } catch (e: Exception) { ui = ui.copy(error = "Could not cancel it: " + errorText(e)) }
                loadSchedule()
            }
        }
        override fun modeSheet() { ui = ui.copy(sheet = ChatSheet.Mode) }
        override fun modelSheet() { ui = ui.copy(sheet = ChatSheet.Model) }
        override fun agents() { ui = ui.copy(sheet = ChatSheet.Agents("agent")) }
        override fun tasks() { ui = ui.copy(sheet = ChatSheet.Agents("task")) }
        override fun openAgent(toolUseId: String) { ui = ui.copy(sheet = ChatSheet.Agent(toolUseId)) }
        override fun recall(p: PendingInjection) {
            act {
                if (api.chats.recall(chatId, p.uuid)) ui = ui.copy(draft = (p.text + if (ui.draft.isBlank()) "" else "\n" + ui.draft), localPending = ui.localPending.filter { it.uuid != p.uuid })
                else ui = ui.copy(notice = "Claude already has it")
            }
        }
        // A tap sends it as written (the web's sendSuggestion), whatever is in the box.
        override fun useSuggestion(s: ChatSuggestion) {
            val text = s.text.trim()
            if (text.isEmpty() || view.busy) return
            ui = ui.copy(retiredSuggestion = s.uuid.ifEmpty { s.text }, sentSeq = ui.sentSeq + 1, retiredRecap = chat.recap?.key ?: ui.retiredRecap)
            scope.launch {
                try { api.chats.send(chatId, text) } catch (e: Exception) {
                    ui = ui.copy(draft = text)
                    if (ChatSleep.noSession(e)) wakeChat("resume", text, known = ChatSleep.asleep(paneRowNow()))
                    else ui = ui.copy(error = "The message did not go: " + errorText(e))
                }
            }
        }
        override fun dismissSuggestion() { act { api.chats.dismissSuggestion(chatId) } }
        override fun pullChanges() {
            if (pullOk) { ui = ui.copy(sheet = ChatSheet.Pull, error = null); return }
            if (ui.pulling) return
            ui = ui.copy(pulling = true, error = null)
            scope.launch {
                ui = try {
                    val r = api.workers.pullChat(chatId)
                    ui.copy(pulling = false, notice = r.words)
                } catch (e: Exception) {
                    val m = errorText(e)
                    ui.copy(pulling = false, error = if (m == ErrorWords.NOT_SUPPORTED) m else "Could not bring the changes back: $m")
                }
            }
        }
        override fun dismissRecap() {
            val r = chat.recap ?: return
            ui = ui.copy(retiredRecap = r.key)
            act { api.chats.dismissRecap(chatId) }
        }
        // The answer lands in the sheet only if that question's sheet is still open; it is kept nowhere else.
        override fun askAside(question: String) {
            val q = question.trim()
            if (q.isEmpty()) return
            val asking = ChatSheet.Aside(question = q, asked = true)
            ui = ui.copy(sheet = asking)
            scope.launch {
                val done = try { asking.copy(answer = api.chats.aside(chatId, q)) } catch (e: Exception) { asking.copy(error = errorText(e)) }
                if (ui.sheet == asking) ui = ui.copy(sheet = done)
            }
        }
        override fun dismissAgents() { act { api.chats.dismissAgents(chatId, all = true) } }
        override fun setMode(mode: String) { act { api.chats.setPermissionMode(chatId, mode) } }
        override fun setModel(model: String) { act { api.chats.setModel(chatId, model) } }
        // Sent as the person's: the server holds it against Claude's titles. Not sent when nothing was changed.
        override fun rename(title: String) { TitleBy.toSend(view.title, title)?.let { t -> act { api.chats.rename(chatId, t) } } }
        override fun letClaudeName() {
            scope.launch {
                ui = try { ui.copy(error = null, notice = TitleBy.words(api.chats.autoTitle(chatId), chat = true)) }
                catch (e: Exception) { ui.copy(error = errorOrUnsupported(e)) }
            }
        }
        // A sleeping chat has no Claude to end: closing it forgets the parked pane, as the workbench does.
        override fun close() { act { if (view.asleep) api.terminals.discard(chatId) else api.chats.close(chatId); back() } }
        override fun park() { act { api.terminals.park(chatId); back() } }
        override fun bubble() { host.openBubble(chatId) }
        override fun openInMain() { host.openInMain("/chat/$chatId") }
        // In the bubble the main window opens at Factories (it has no address for one run); in the app, the run itself.
        override fun openFactory(runId: String) { if (host.isBubble) host.openInMain("/factories/run/" + runId) else nav.to(FactoryRoutes.run(runId)) }
        override fun allow(e: ChatEntry, always: Boolean) { act(e.id) { api.chats.allow(chatId, e.requestId, if (always) true else null) } }
        override fun deny(e: ChatEntry) { act(e.id) { api.chats.deny(chatId, e.requestId) } }
        override fun answer(e: ChatEntry, answers: Map<String, String>, notes: Map<String, String>) {
            drafts.clearAnswer(chatId, e.id)
            act(e.id) {
                if (e.status == "unanswered" || e.status == "cancelled") {
                    // As the web words it: the notes go into the message itself.
                    val text = if (notes.isEmpty()) null else "Answering the question from before the session restarted:\n" +
                        answers.entries.joinToString("\n") { (q, a) -> "$q -> $a" + (notes[q]?.let { " (note: $it)" } ?: "") }
                    api.chats.answerClosed(chatId, e.id, answers, text)
                } else api.chats.answer(chatId, e, answers, notes)
            }
        }
        override fun dismissQuestion(e: ChatEntry) { drafts.clearAnswer(chatId, e.id); act(e.id) { api.chats.dismissQuestion(chatId, e.requestId) } }
        override fun savedAnswer(e: ChatEntry) = drafts.loadAnswer(chatId, e.id)
        override fun keepAnswer(e: ChatEntry, picks: List<ChatDrafts.Pick>) = drafts.saveAnswer(chatId, e.id, picks)
        override fun factory(e: ChatEntry, choice: String, note: String?) {
            val run = (e.raw["runId"] as? JsonPrimitive)?.content ?: return
            act(e.id) { api.factories.finish(run, choice, note) }
        }
        override fun factoryDiff(e: ChatEntry) {
            val run = (e.raw["runId"] as? JsonPrimitive)?.content ?: return
            act(e.id) { val d = api.factories.diff(run); ui = ui.copy(factoryDiffs = ui.factoryDiffs + (e.id to (d.diff + if (d.truncated) "\n… (cut short)" else ""))) }
        }
        override fun cancelWorkerJob(e: ChatEntry) {
            val job = e.workerJob.job.ifEmpty { return }
            act(e.id) { api.workers.cancelJob(job) }
        }
        override fun media(m: ChatMedia) {
            when {
                m.kind == "image" -> ui = ui.copy(sheet = ChatSheet.Picture(m))
                m.kind == "video" -> ui = ui.copy(sheet = ChatSheet.Video(m))
                m.kind == "embed" && m.openUrl != null -> host.openExternal(m.openUrl)
                m.path != null -> act {
                    // Through the app's downloads: a notification with progress, then tap to open.
                    val name = m.filename.ifEmpty { m.path.substringAfter("name=", "file").substringBefore('&') }
                    // The file's card shows the progress, then where it went.
                    val key = m.path
                    val dl = MediaDownloads.states
                    dl[key] = MediaDownloads.State(0, m.size)
                    try {
                        val saved = Downloads.save(ctx, name, size = m.size, onProgress = { n -> dl[key] = MediaDownloads.State(n, m.size) }) { sink ->
                            api.transport.download(ApiRequest("GET", m.path.substringBefore('?'), queryOf(m.path)), sink)
                        }
                        dl[key] = MediaDownloads.State(saved.size, saved.size, savedWhere = saved.where + "/" + saved.name)
                    } catch (e: Exception) { dl[key] = MediaDownloads.State(failed = true); throw e }
                }
            }
        }
    }, secretsSheet = { ChatSecretsRoute(api, chatId, grants) { ui = ui.copy(sheet = null) } },
        pullSheet = { PcPullRoute(api, chatId, view.runsOn?.name.orEmpty(), onOpen = pullOpen) { ui = ui.copy(sheet = null) } })
    // The sheet is shut and a pull is going (hidden, or started on another screen): its end is said here.
    PcPullFollow(api, chatId, on = pullOk && view.runsOn != null, pulling = view.runsOn?.pulling == true, pcName = view.runsOn?.name.orEmpty(), sheetOpen = ui.sheet is ChatSheet.Pull) { words, bad ->
        ui = if (bad) ui.copy(error = words) else ui.copy(notice = words)
    }
}

internal fun queryOf(path: String): Map<String, String?> = path.substringAfter('?', "").split('&').filter { it.isNotEmpty() }.associate {
    URLDecoder.decode(it.substringBefore('='), "UTF-8") to URLDecoder.decode(it.substringAfter('=', ""), "UTF-8")
}

private fun nameAndSize(ctx: Context, u: Uri): Pair<String, Long> {
    var name = u.lastPathSegment?.substringAfterLast('/') ?: "file"
    var size = -1L
    runCatching {
        ctx.contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                c.getString(0)?.let { name = it }
                if (!c.isNull(1)) size = c.getLong(1)
            }
        }
    }
    if (size < 0) size = runCatching { ctx.contentResolver.openInputStream(u)?.use { s -> var n = 0L; val b = ByteArray(65536); while (true) { val r = s.read(b); if (r < 0) break; n += r }; n } }.getOrNull() ?: 0L
    return name to size
}

/** Stream a download into the phone's Downloads. Answers the file's name. */
private suspend fun saveToDownloads(ctx: Context, fallback: String, fetch: suspend (OutputStream) -> String?): String = withContext(Dispatchers.IO) {
    val tmp = File.createTempFile("crundi-download", null, ctx.cacheDir)   // the prefix must be 3+ characters ("dl" threw)
    try {
        val name = (tmp.outputStream().use { fetch(it) } ?: fallback).ifEmpty { fallback }.replace('/', '_')
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, name); put(MediaStore.Downloads.IS_PENDING, 1) }
            val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IOException("Downloads is not available")
            ctx.contentResolver.openOutputStream(uri)?.use { out -> tmp.inputStream().use { it.copyTo(out) } }
            ctx.contentResolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
        } else {
            @Suppress("DEPRECATION")
            val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            val target = (ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: dir)
            target.mkdirs()
            tmp.copyTo(File(target, name), overwrite = true)
        }
        name
    } finally { tmp.delete() }
}

/** Open a path from the chat in the file viewer, or copy it. Relative paths are the project's. */
@Composable
private fun PathMenu(path: String, project: String, onOpen: (String) -> Unit, onDismiss: () -> Unit) {
    val clipboard = LocalClipboardManager.current
    val ctx = LocalContext.current
    val shell by LocalAppServices.current.shell.state.collectAsStateWithLifecycle()
    val root = shell.projects.firstOrNull { it.alias.equals(project, true) }?.path.orEmpty()
    val bare = path.replace(Regex(":\\d+(:\\d+)?$"), "")
    val full = if (bare.startsWith("/") || root.isEmpty()) bare else root.trimEnd('/') + "/" + bare.removePrefix("./")
    CrundiDialog(bare.substringAfterLast('/').ifEmpty { bare }, onDismiss = onDismiss, dismiss = null) {
        Column {
            // What Claude wrote, as it wrote it; the full path is only for opening.
            Text(path, style = CrundiType.Code.copy(color = CrundiColors.TextMuted), modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp))
            // Over the chat, which stays as it is underneath.
            ListRow("Open", icon = "file", onClick = { onDismiss(); onOpen(full) })
            // Copy text: exactly what Claude wrote. Copy path: the full path worked out from it.
            ListRow("Copy text", icon = "copy", onClick = {
                clipboard.setText(AnnotatedString(path)); onDismiss()
                Toast.makeText(ctx, "Text copied", Toast.LENGTH_SHORT).show()
            })
            if (full != path) ListRow("Copy path", icon = "copy", onClick = {
                clipboard.setText(AnnotatedString(full)); onDismiss()
                Toast.makeText(ctx, "Path copied", Toast.LENGTH_SHORT).show()
            })
        }
    }
}

/** A link in the chat: open it, or copy it. */
@Composable
private fun LinkMenu(url: String, onDismiss: () -> Unit) {
    val clipboard = LocalClipboardManager.current
    val ctx = LocalContext.current
    val host = LocalHost.current
    val name = runCatching { URI(url).host }.getOrNull()?.removePrefix("www.") ?: "Link"
    CrundiDialog(name, onDismiss = onDismiss, dismiss = null) {
        Column {
            Text(url, style = CrundiType.Code.copy(color = CrundiColors.TextMuted), maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp))
            ListRow("Open", icon = "external-link", onClick = { onDismiss(); host.openExternal(url) })
            ListRow("Copy link", icon = "copy", onClick = {
                clipboard.setText(AnnotatedString(url)); onDismiss()
                Toast.makeText(ctx, "Link copied", Toast.LENGTH_SHORT).show()
            })
        }
    }
}

/** Code in Claude's text, tapped: copy it (the web shows a copy button by it). */
@Composable
private fun CodeMenu(code: String, onDismiss: () -> Unit) {
    val clipboard = LocalClipboardManager.current
    val ctx = LocalContext.current
    CrundiDialog("Code", onDismiss = onDismiss, dismiss = null) {
        Column {
            Text(code, style = CrundiType.Code.copy(color = CrundiColors.TextPrimary), maxLines = 6, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp))
            ListRow("Copy", icon = "copy", onClick = {
                clipboard.setText(AnnotatedString(code)); onDismiss()
                Toast.makeText(ctx, "Copied", Toast.LENGTH_SHORT).show()
            })
        }
    }
}
