package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsSheetRow
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.runtime.mutableIntStateOf
import mv.obitech.crundi.ui.components.LocalCodeFill
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.components.LocalOwnScrollGuard
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import mv.obitech.crundi.api.model.ChatWaitingOn
import mv.obitech.crundi.ui.ds.DsPullHint
import mv.obitech.crundi.ui.ds.DsWaitLine
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsWorkTimer
import mv.obitech.crundi.ui.ds.DsChatIcon
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.RowScope
import androidx.compose.runtime.Stable
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.focusGroup
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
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
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import java.io.File
import java.io.IOException
import java.io.OutputStream
import java.net.URI
import java.net.URLDecoder
import kotlin.reflect.KProperty
import kotlinx.coroutines.CancellationException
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
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.WorkersApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatMedia
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.folder
import mv.obitech.crundi.api.model.PendingInjection
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.ui.components.LocalLinkTap
import mv.obitech.crundi.ui.components.LocalPathTap
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.errorText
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
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.planning.FactoryRoutes
import mv.obitech.crundi.ui.shell.ChatOnScreenEffect
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsChatLog
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.DropKind
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.PaneDrop
import mv.obitech.crundi.ui.workbench.ParkedBody
import mv.obitech.crundi.ui.workbench.LocalPaneResume
import mv.obitech.crundi.ui.workbench.PaneCarry
import mv.obitech.crundi.ui.ds.DsPeekStrip
import mv.obitech.crundi.ui.ds.ParkedCardModel
import mv.obitech.crundi.ui.ds.ParkedMode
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
    /** "Icon…" (3.13): the chat icon picker (ChatIconSheet.kt). */
    data object Icon : ChatSheet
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
    /** The project's scheduled messages and their list. */
    val schedule: ScheduleUi = ScheduleUi(),
    /** The composer's own: its menus, the upload that failed, what its menus loaded (Composer.kt). */
    val composer: ComposerUi = ComposerUi(),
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
    /** The server keeps chat icons (capability "chat-icons"): "…" offers Icon…. */
    val iconsOk: Boolean = false,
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
    /** The chat's own icon (3.13), from its live state or its row in the list. */
    val icon get() = chat.icon ?: pane?.icon
    /** What it waits on (3.2.6), while it is awake and has not ended. */
    val waitingOn get() = chat.waitingOn?.takeIf { !chat.exited && !asleep }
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
    /** Put these agents or commands away (a row's Dismiss, or "Dismiss all" of one list; 3.7.2). */
    fun dismissAgents(ids: List<String>) {}
    /** The alert line over the composer closed (its x, or a swipe). */
    /** The "…" info row (D10): copy the session id. */
    fun copySessionId() {}
    /** What it waits on, pressed (3.2.6), where the target is outside the chat: a PC's row in Workers, the usage meters. */
    fun openWaiting(w: ChatWaitingOn) {}
    /** The goal bar's Clear: "/goal clear", sent as Send sends (queued while it works). */
    fun clearGoal() {}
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
    // The Director's band: which card a factory wait line points at, and a count so a second press brings it again.
    // Opened at a card (a run's Waiting row: LocalChatCard), the band brings that one into view first.
    val openCard = LocalChatCard.current
    val openTick = LocalChatCardTick.current
    var bandFocus by remember { mutableStateOf(openCard) }
    var bandTick by remember { mutableIntStateOf(0) }
    // A second press on the same row (the docked chat: a new tick) brings the card again.
    LaunchedEffect(openCard, openTick) { if (openCard != null) { bandFocus = openCard; bandTick++ } }
    CompositionLocalProvider(
        LocalDensity provides Density(d.density, d.fontScale * (pane?.fontScale ?: ChatTextSize.scale(LocalContext.current))),
        LocalPathTap provides { p: String -> pathMenu = p },
        LocalLinkTap provides { u: String -> linkMenu = u },
    ) {
    // A file (or folder) dragged here from Files: its reference goes into the
    // message box, as dropping it on a chat does on the web.
    val draftNow = rememberUpdatedState(ui.draft)
    // Peek (build spec 4, O4 and O7): the parked card gives way to the conversation, the peek strip and the
    // composer, whose send wakes the chat and then sends. Off again once the chat is awake.
    var peekOn by rememberSaveable(c.id) { mutableStateOf(false) }
    LaunchedEffect(ui.asleep) { if (!ui.asleep) peekOn = false }
    val peeking = ui.asleep && peekOn
    val asleepNow = rememberUpdatedState(ui.asleep)
    val composerFocus = remember(c.id) { FocusRequester() }
    LaunchedEffect(peeking) { if (peeking) runCatching { composerFocus.requestFocus() } }
    LaunchedEffect(c.id) {
        PaneDrop.inserts.collect { ins ->
            if (ins.key == "chat:" + c.id) {
                val d0 = draftNow.value
                actions.draft(if (d0.isBlank()) ins.text + " " else d0.trimEnd() + " " + ins.text + " ")
                // Dropped on a peeked chat: it is resumed, the drop waiting in the box (as the web's).
                if (asleepNow.value) actions.wake(ParkedMode.RESUME)
            }
        }
    }
    val dropHere = PaneDrop.hovered("chat:" + c.id)
    // The web's .cc-root (issue 9): a phone, or the chat on its own, is --bg0 with its code on --bg1; a panel on a
    // wider screen is --bg1 with its code on --bg0.
    val panel = ui.inPane && !dsPhone()
    CompositionLocalProvider(LocalCodeFill provides chatCodeFill(panel)) {
    BoxWithConstraints(
        modifier.fillMaxSize().background(chatGround(panel))
            // Asleep, it runs nothing: a drop is refused, as on a parked pane (DropKind.Parked); while peeking it
            // takes it, resuming the chat with the drop in the box.
            .paneDropTarget("chat:" + c.id, if (ui.asleep && !peeking) DropKind.Parked else DropKind.Chat)
            .then(if (dropHere) Modifier.border(DsDimens.FocusWidth, DsColors.Accent) else Modifier),
    ) {
        val tall = maxHeight
        // Wide enough for the chat's sheets to stand at their own width.
        val wide = maxWidth >= 600.dp
        // The suggested next message shows while the chat is idle and it has not been sent or dropped.
        val sugOn = c.suggestion?.let { sug -> !ui.busy && !c.exited && sug.text.isNotBlank() && sug.uuid.ifEmpty { sug.text } != ui.retiredSuggestion } == true
        val asleep = ui.asleep
        val logControl = remember(c.id) { ChatLogControl() }
        Column(Modifier.fillMaxSize().imePadding()) {
            if (!ui.inPane) ChatHeader(ui, actions, secretsSheet)
            // Docked beside a factory run (3.4.4, decision 14): the dock's head with the chat's own tools.
            else LocalChatDock.current?.let { dock -> DockedChatHeader(ui, actions, dock, secretsSheet) }
            if (!ui.inPane) LocalUnderChatHead.current?.invoke()
            // The PC is in the header's kind and the sheet's info row, "Bring changes back" in "…", everywhere (D23).
            if (!asleep && !c.loaded) { DsTheme { DsLoading(Modifier.weight(1f).semantics { contentDescription = "Opening the chat" }) }; return@Column }
            if (asleep) Box(Modifier.weight(1f).fillMaxWidth()) { SleepingChat(ui, actions, peeking) { peekOn = it } } else {
                // Pull up past the last message for a side question (3.10): on a server with chat-aside.
                val pull = rememberChatPullUp(enabled = ui.asideOk && !c.exited) { actions.sheet(ChatSheet.Aside()) }
                // The band over the log's foot (owner, issue 11 reopened; as the web's): the recap, the goal and the
                // suggestion lie over the transcript, which runs on to the composer behind and beside them. Each card
                // has its own fill, the band none, and a tap beside them reaches the log. The log gets the band's
                // measured height as room at its end, so its last message scrolls clear; measured only when its size
                // changes (nothing redrawn while idle). The wait line stays in flow, the composer's top line.
                val sug = c.suggestion?.takeIf { sugOn }
                val recap = ui.recap
                val bandOn = sug != null || recap != null || c.goal != null
                var bandPx by remember { mutableIntStateOf(0) }
                val band = if (!bandOn) 0.dp else with(LocalDensity.current) { bandPx.toDp() }
                Box(Modifier.weight(1f).fillMaxWidth().chatPullWatch(pull).testTag("chat-log-area")) {
                    CompositionLocalProvider(LocalOwnScrollGuard provides pull) {
                        Column(Modifier.fillMaxSize()) { ChatLog(ui, actions, logControl, listModifier = Modifier.nestedScroll(pull), bottomRoom = band) }
                    }
                    // In the composer's column (at most 820, its margins): recap, goal, suggestion, as the web's cc-above.
                    if (bandOn) Column(
                        Modifier.align(Alignment.BottomCenter).widthIn(max = DsChatLog.MaxW).fillMaxWidth()
                            .onSizeChanged { bandPx = it.height }.testTag("chat-band"),
                    ) {
                        // Where the chat stands, for someone coming back to it; the composer's margins and width (issue 3).
                        recap?.let { r -> RecapCard(r, actions::dismissRecap, Modifier.padding(horizontal = DsDimens.S2, vertical = DsDimens.S1).testTag("chat-recap")) }
                        // The goal (/goal, 3.1); nothing without one.
                        ChatGoalBar(c.goal, onClear = actions::clearGoal, Modifier.padding(horizontal = DsDimens.S2, vertical = DsDimens.S1))
                        // The suggested next message (3.1; the web's cc-above__sug), at the right like a message of yours;
                        // only the chip has a fill (issues 4b and 11).
                        if (sug != null) Box(
                            Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2).padding(bottom = DsDimens.S1).testTag("chat-sug"),
                            contentAlignment = Alignment.CenterEnd,
                        ) {
                            DsTheme { SuggestionBubble(sug.text, { actions.useSuggestion(sug) }, actions::dismissSuggestion) }
                        }
                    }
                    // Under the last message, in the log's own bottom room, over the band (never over the chip);
                    // drawn from the finger's pull only.
                    val ring = LocalChatPullPreview.current ?: pull.progress
                    if (ring > 0f) DsTheme { DsPullHint(ring, Modifier.align(Alignment.BottomCenter).padding(bottom = band).testTag("chat-pull")) }
                }
            }
            // Under the log, in the transcript's own column: at most 820, centred in a wide pane (F26, as the web's full
            // screen and the compact page), so the wait line and the box stand under the messages they belong to.
            // Asleep, the parked card stands in the composer's place (O4) until Peek brings the composer back.
            if (!asleep || peeking) Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) { Column(Modifier.widthIn(max = DsChatLog.MaxW).fillMaxWidth()) {
            // What it waits on (3.2.6), the composer's width, just above it: a press goes to it.
            // The Director's chat (3.4.4): the run's cards (view.waiting) in a band over the wait line, answered in place;
            // a factory wait line brings its card into view. The same on the compact chat page (the bubble shows this screen).
            val directorRun = (c.factory ?: ui.pane?.factory)?.takeIf { it.role == "manager" }?.runId?.takeIf { it.isNotEmpty() }
            if (directorRun != null) DsTheme { mv.obitech.crundi.ui.planning.FactoryChatBand(directorRun, focus = bandFocus, focusTick = bandTick) }
            ui.waitingOn?.let { w ->
                DsTheme {
                    // Its ring on the message text's left edge (16), inside the field's (8): owner, issue 6; the web's cc-wait.
                    DsWaitLine(w.line, { chatGoWaiting(w, actions, logControl, onFactory = if (directorRun != null) { id -> bandFocus = id; bandTick++ } else null) }, Modifier.padding(horizontal = DsChatLog.Pad).testTag("chat-wait"))
                }
            }
            if (ui.notice != null) DsTheme { DsAlertLine(DsAlertTone.Done, ui.notice, Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2, vertical = DsDimens.S1), icon = "check") }
            // The composer, its alert line (ui.error and a failed upload) and its menus (Composer.kt).
            // Peeking, the box takes the focus (O7) and its model pill names the parked conversation's model
            // (the row's gauge) while the chat itself is not running to say it.
            ChatComposer(if (peeking) peekComposerUi(ui) else ui, actions, Modifier.focusRequester(composerFocus).focusGroup())
            } }
        }
        if (ui.schedule.open && c.loaded) SchedulePanel(
            ui.schedule, actions,
            Modifier.align(Alignment.BottomCenter).padding(DsDimens.S2).heightIn(max = tall * 0.82f), all = ui.composer.all,
        )
        pathMenu?.let { p -> PathMenu(p, c.folder.ifEmpty { ui.pane?.folder.orEmpty() }, onOpen = { viewing = it }) { pathMenu = null } }
        viewing?.let { p -> FileViewDialog(p, c.folder.ifEmpty { ui.pane?.folder.orEmpty() }) { viewing = null } }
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
            // The header's key button holds its popover; elsewhere (the phone, a pane) it opens here (a sheet on a phone).
            else if (s is ChatSheet.Secrets) { if (ui.inPane || !chatToolsShown()) secretsSheet() }
            else if (s is ChatSheet.Pull) pullSheet()
            else if (s == ChatSheet.Plan) ChatPlanPanel(ui, actions) { actions.sheet(null) }
            else if (s is ChatSheet.Aside) AsideSheet(s, actions) { actions.sheet(null) }
            else if (s == ChatSheet.Icon) ChatIconPicker(c.id, ui.icon, onDismiss = { actions.sheet(null) })
            // The header's buttons draw their own popover; elsewhere (the phone, a pane's sheet) the list is a sheet here.
            else if (s is ChatSheet.Agents) { if (ui.inPane || !chatToolsShown()) DsTheme { ChatAgentsSheet(s.kind, ui, actions) } }
            else if (s is ChatSheet.Agent) DsTheme {
                val ag = c.agents[s.toolUseId]
                ChatAgentView(ag, c.id, ui.open, actions, onBack = { actions.sheet(ChatSheet.Agents(ag?.kind ?: ChatAgentsList.AGENT)) }, onClose = { actions.sheet(null) })
            }
            else if (s is ChatSheet.Menu) {
                // Outside a workbench pane the chat has its own text size (the pane's A−/A+ applies inside one).
                val ctx = LocalContext.current
                // Docked beside a run, the chat's own size applies too (DockedChat reads it into the pane).
                val text = if (LocalPane.current == null || LocalChatDock.current != null) ({ ChatTextSize.px(ctx) }) else null
                ChatMenuOverlay(ui.title, chatMenuRows(ui, actions, text, if (text != null) ({ px: Int -> ChatTextSize.set(ctx, px) }) else null, pillShown = chatPillShown(), toolsShown = !ui.inPane && chatToolsShown())) { actions.sheet(null) }
            }
            // Rename chat and Close chat are questions: on the phone a form sheet from the bottom, as every other (F58).
            else if (dsPhone() && (s is ChatSheet.Rename || s == ChatSheet.Close)) ChatQuestionSheet(s, ui, actions)
            else SheetOverlay({ actions.sheet(null) }) { ChatSheetContent(s, ui, actions, wide) }
        }
    }
    }
    }
}

/** The chat as the peek composer shows it: with no model of its own yet, the parked row's (its gauge's). */
internal fun peekComposerUi(ui: ChatUi): ChatUi {
    val c = ui.chat
    if (c.model.isNotEmpty() || c.modelId.isNotEmpty()) return ui
    val g = ui.pane?.gauge
    val id = g?.model.orEmpty().ifEmpty { ui.pane?.model.orEmpty() }
    val name = g?.modelName.orEmpty()
    if (id.isEmpty() && name.isEmpty()) return ui
    return ui.copy(chat = c.copy(model = name.ifEmpty { id }, modelId = id))
}

/** The chat's ground (issue 9, the web's .cc-root): --bg1 in a panel on a wider screen, else --bg0. */
internal fun chatGround(panel: Boolean) = if (panel) DsColors.Bg1 else DsColors.Bg0

/** Code in the chat (the web's --cc-code): the other of the two, so it stands out from the ground. */
internal fun chatCodeFill(panel: Boolean) = if (panel) DsColors.Bg0 else DsColors.Bg1

/**
 * A sleeping chat (build spec 4, 3.1 and 3.2): what it showed at 45% with the parked card at its foot in the
 * composer's place (ParkedBody), the same on the chat screen, in the bubble and in a workbench pane. The copy is
 * what this screen already holds when it was open as the chat went to sleep, or else the server's preview of
 * the parked chat. [peek]: the conversation at full, readable and scrollable, with the peek strip under it; the
 * composer under that is the screen's own (ChatScreen), whose send wakes the chat and then sends. Answering a
 * card in the peeked conversation wakes it too, where it is asked again.
 */
@Composable
private fun SleepingChat(ui: ChatUi, actions: ChatActions, peek: Boolean, onPeek: (Boolean) -> Unit) {
    val row = ui.pane ?: return
    val shown = ui.chat.visible
    val copy = ui.chat.loaded && shown.isNotEmpty()
    if (peek) {
        val at = remember(row.id, row.parkedAt) { System.currentTimeMillis() }
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.weight(1f).fillMaxWidth()) {
                if (copy) ParkedChatPeek(shown) { actions.wake(ParkedMode.RESUME) } else ParkedChatPreview(row.id, peek = true) { actions.wake(ParkedMode.RESUME) }
            }
            DsTheme {
                DsPeekStrip(remember(row, at) { ParkedCardModel.of(row, at).strip }, { onPeek(false) }, Modifier.testTag("chat-peek-strip"))
            }
        }
        return
    }
    ParkedBody(
        row, actions::wake, busy = ui.waking, error = ui.error, onDismissError = actions::alertDismiss, onPeek = { onPeek(true) },
        preview = { if (copy) ParkedChatCopy(shown) else ParkedChatPreview(row.id) },
    )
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
private fun ChatHeader(ui: ChatUi, actions: ChatActions, secretsSheet: @Composable () -> Unit = {}) {
    val c = ui.chat
    // The project's display name (chat-project-name), the alias on an older server: the letters and the sub line say it.
    val project = ui.pane?.projectName?.takeIf { it.isNotEmpty() } ?: c.home.ifEmpty { ui.pane?.project.orEmpty() }
    val head = chatHead(c.state, c.exited, ui.asleep, ui.waking != null, waiting = ui.waitingOn, wakeMode = ui.waking.orEmpty(), why = ParkedCardModel.why(ui.pane?.reason))
    val run = (c.factory ?: ui.pane?.factory)?.runId?.takeIf { it.isNotEmpty() }
    // From 641 the header carries the tools (3.9: Agents, Commands, Secrets, Aa, "…"); on the phone "…" alone, with the agents' mark.
    val wide = chatToolsShown()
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
                        // The chat's own icon before its title (3.13), in the title's colour.
                        DsChatIcon(ui.icon, size = DsDimens.ChatIconHead, tint = DsColors.T1)
                        Text(
                            ui.title, style = DsType.PhTitlePhone, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false).semantics { heading() },
                        )
                        if (ui.titleMine) DsIcon("pencil", size = DsDimens.IconRow, tint = DsColors.T3, contentDescription = "You named this. Claude will not rename it.")
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.ConnGap)) {
                        // The live pulse only while it works (rule 2: nothing moves at rest).
                        head.dot?.let { DsStatusDot(it, live = head.live, label = if (head.word.isEmpty()) "Idle" else null) }
                        Text(
                            chatSubLine(project, ui.runsOn, ui.pulling, head.word, branch = ui.pane?.worktree?.tag), style = DsType.Meta.copy(color = DsColors.T2),
                            maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false),
                        )
                        // "Working 0:42" (D15): the timer only while it works and this header shows; none while it waits.
                        if (head.timer && c.workingSince > 0) DsWorkTimer(c.workingSince)
                    }
                }
                // Wider than a phone the plan pill stands before the tools (the compact page's #cp-plan-slot, F334); a plan
                // to read opens it. On a phone "Planning" is the sheet's first line and the plan its "Show the plan".
                if (chatPillShown()) chatPlanState(ui)?.let { st -> DsPlanPill(st, { actions.sheet(ChatSheet.Plan) }) }
                if (wide) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.PhToolsGap)) {
                    for (kind in listOf(ChatAgentsList.AGENT, ChatAgentsList.TASK)) Box {
                        val open = ui.sheet == ChatSheet.Agents(kind)
                        ChatAgentsButton(kind, c.agents, open, { actions.sheet(if (open) null else ChatSheet.Agents(kind)) })
                        if (open) ChatAgentsSheet(kind, ui, actions)
                    }
                    if (ui.secretsOk) Box {
                        val open = ui.sheet == ChatSheet.Secrets
                        DsIconButton("key", "Secrets for this chat", { actions.sheet(if (open) null else ChatSheet.Secrets) }, count = ui.secretGrants, open = open)
                        if (open) secretsSheet()
                    }
                    if (!ui.inPane) ChatTextSizeButton()
                }
                DsIconButton(
                    "more", "More", { actions.sheet(ChatSheet.Menu) }, open = ui.sheet == ChatSheet.Menu,
                    // On the phone one mark says agents are on show (O3e): live green while any runs, grey when all have finished.
                    mark = if (wide) null else ChatAgentsList.mark(c.agents),
                    markLive = !wide && ChatAgentsList.mark(c.agents) == DsDotKind.Ok,
                )
            }
            Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
            if (run != null) FactoryLine { actions.openFactory(run) }
        }
    }
}

/**
 * A chat docked beside a factory run (3.4.4): the Director's chat at the right of the run screen. Its header is
 * the dock's [head] (crown, "Director", the run and its mono id, the live dot and timer), then the chat's own tools:
 * Secrets and Text size from 591 wide (under it they are rows of "…", as the web's chat header folds them),
 * Full screen ([onFull]: the chat on its own), "…" (the chat's sheet: Bring changes back and the rest) and Close.
 */
@Stable
class ChatDock(val onClose: () -> Unit, val onFull: (() -> Unit)?, val head: @Composable RowScope.() -> Unit)

/** Set by the run screen around its docked chat: [ChatScreen] draws [DockedChatHeader] in a pane's place. */
val LocalChatDock = androidx.compose.runtime.compositionLocalOf<ChatDock?> { null }

/** From this wide the docked header shows Secrets and Text size itself (the design system's panel folds). */
internal val DOCK_TOOLS_W = 591.dp

@Composable
private fun DockedChatHeader(ui: ChatUi, actions: ChatActions, dock: ChatDock, secretsSheet: @Composable () -> Unit) {
    DsTheme {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val roomy = maxWidth >= DOCK_TOOLS_W
            ChatDockHeader(dock) {
                if (roomy && ui.secretsOk) Box {
                    val open = ui.sheet == ChatSheet.Secrets
                    DsIconButton("key", "Secrets for this chat", { actions.sheet(if (open) null else ChatSheet.Secrets) }, count = ui.secretGrants, open = open)
                    if (open) secretsSheet()
                }
                if (roomy) ChatTextSizeButton()
                DsIconButton("more", "More", { actions.sheet(ChatSheet.Menu) }, open = ui.sheet == ChatSheet.Menu)
            }
        }
    }
}

/** The docked header's row: the dock's head, the [tools], Full screen and Close; 40 high over a hairline. */
@Composable
internal fun ChatDockHeader(dock: ChatDock, tools: @Composable RowScope.() -> Unit) {
    Column(Modifier.fillMaxWidth().background(DsColors.Bg1)) {
        Row(
            Modifier.fillMaxWidth().height(mv.obitech.crundi.ui.ds.DsPlanningDimens.LcardHead).padding(start = DsDimens.S3, end = DsDimens.S1).testTag("chat-dock-head"),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) { dock.head(this) }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.PhToolsGap)) {
                tools()
                dock.onFull?.let { DsIconButton("maximize", "Full screen", it) }
                DsIconButton("x", "Hide the Director's chat", dock.onClose)
            }
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
    }
}

/** The list of one kind (3.7.2): a popover under its header button, or a sheet on the phone and from a sheet's row. */
@Composable
internal fun ChatAgentsSheet(kind: String, ui: ChatUi, actions: ChatActions) {
    val agents = ui.chat.agents
    ChatAgentsPopover(
        kind, agents,
        onOpenAgent = { actions.sheet(ChatSheet.Agent(it)) },
        onDismiss = { actions.dismissAgents(listOf(it)) },
        onDismissAll = { actions.dismissAgents(ChatAgentsList.shown(agents, kind).map { it.toolUseId }) },
        onClose = { actions.sheet(null) },
    )
}

/** The chat's Text size outside a pane ("Aa", 3.7.4): A− Smaller, A+ Larger, Reset, with the size now as its description. */
@Composable
private fun ChatTextSizeButton() {
    val ctx = LocalContext.current
    var open by remember { mutableStateOf(false) }
    Box {
        DsIconButton("type", "Text size", { open = !open }, open = open, text = "Aa")
        DsMenu(expanded = open, onDismiss = { open = false }, title = "Text size", description = "${ChatTextSize.px(ctx)} px", alignEnd = true) {
            DsMenuItem("A\u2212 Smaller", { ChatTextSize.set(ctx, ChatTextSize.px(ctx) - 1) }, tick = false, icon = "minus")
            DsMenuItem("A+ Larger", { ChatTextSize.set(ctx, ChatTextSize.px(ctx) + 1) }, tick = false, icon = "plus")
            DsMenuItem("Reset to ${ChatTextSize.BASE} px", { ChatTextSize.set(ctx, ChatTextSize.BASE); open = false }, tick = false, icon = "rotate-ccw")
        }
    }
}

/** Where a press on the wait line goes (3.2.6): the card in the log, the plan, the Commands list; the rest leave the chat. */
internal fun chatGoWaiting(w: ChatWaitingOn, actions: ChatActions, log: ChatLogControl, onFactory: ((String) -> Unit)? = null) {
    val id = w.entryId
    val card = (w.target["id"] as? kotlinx.serialization.json.JsonPrimitive)?.content
    when {
        id.isNotEmpty() -> log.goTo(id)
        w.kind == "factory" && onFactory != null && !card.isNullOrEmpty() -> onFactory(card)
        w.plan -> actions.sheet(ChatSheet.Plan)
        w.kind == "task" -> actions.sheet(ChatSheet.Agents(ChatAgentsList.TASK))
        else -> actions.openWaiting(w)
    }
}

/** Where a wait the chat cannot show in its log goes: an area of the app, or a route in it, and the main window's [path] from a bubble. */
internal data class ChatWaitPlace(val path: String, val area: mv.obitech.crundi.ui.shell.Area? = null, val route: String? = null)

/**
 * The places outside the chat a wait points at (3.2.6, the web's chatWaitOpen): the usage meters, the PC's row, and a
 * secret asked for whose call is not in the log (F74): the Secrets area, where its request waits for the PIN (the
 * owner's; a collaborator has no Secrets). Null: nowhere to go.
 */
internal fun chatWaitPlace(w: ChatWaitingOn, collaborator: Boolean = false): ChatWaitPlace? = when {
    w.kind == "limit" -> ChatWaitPlace("/?tab=usage", area = mv.obitech.crundi.ui.shell.Area.Usage)
    w.kind == "secret" -> if (collaborator) null else ChatWaitPlace("/?tab=secrets", area = mv.obitech.crundi.ui.shell.Area.Secrets)
    w.pc.isNotEmpty() -> mv.obitech.crundi.ui.operations.WorkerRoutes.worker(w.pc).let { ChatWaitPlace("/$it", route = it) }
    else -> null
}

/** The header's tools stand in it (3.9: from 641); under that they are rows of "…". */
@Composable
internal fun chatToolsShown(): Boolean = LocalConfiguration.current.screenWidthDp > DsDimens.PhoneMaxWidth.value

/**
 * What the header says of a chat's state: the dot (Q4; none once it has exited), whether it pulses, the word
 * (none when idle), and whether the working timer follows it (D15). While it waits on something (3.2.6) the word
 * is "Needs input" when the wait is on the owner and "Waiting" on a background task or the usage limit
 * (ChatWaitingOn.stateWord), and no timer runs.
 */
internal data class ChatHead(val dot: DsDotKind?, val live: Boolean, val word: String, val timer: Boolean = false)

internal fun chatHead(
    state: AgentState, exited: Boolean, asleep: Boolean, waking: Boolean, waiting: ChatWaitingOn? = null,
    /** While waking, the mode it is coming back in: its button's echo is the word (O5). */
    wakeMode: String = ParkedMode.RESUME,
    /** Asleep, why it closed is the word (O5): "Closed while idle". */
    why: String = ParkedCardModel.why(null),
): ChatHead = when {
    waking -> ChatHead(DsDotKind.Parked, false, ParkedMode.echo(wakeMode))
    asleep -> ChatHead(DsDotKind.Parked, false, why)
    exited -> ChatHead(null, false, "Exited")
    waiting != null -> ChatHead(DsDotKind.Warn, false, waiting.stateWord)
    state == AgentState.Working -> ChatHead(DsDotKind.Ok, true, "Working", timer = true)
    state == AgentState.NeedsInput -> ChatHead(DsDotKind.Warn, false, "Needs input")
    state == AgentState.Waiting -> ChatHead(DsDotKind.Warn, false, "Waiting")
    else -> ChatHead(DsDotKind.Ok, false, "")
}

/** The header's second line (the web's #cp-proj): project, the PC ("on Studio PC", "PC offline", "bringing back from"), the state word. */
internal fun chatSubLine(project: String, pc: ChatPc?, pulling: Boolean, word: String, branch: String? = null): String {
    val onPc = pc?.let { (if (it.pulling || pulling) "bringing back from " else "on ") + it.name.ifEmpty { "a PC" } + if (it.online) "" else " · PC offline" }
    // A worktree's chat: "Project · branch" (F36).
    return listOfNotNull(project.ifEmpty { null }, branch?.ifEmpty { null }, onPc, word.ifEmpty { null }).joinToString(" · ").ifEmpty { "Idle" }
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
    /** The header carries its tools (from 641, 3.9): Context, Agents, Commands, Secrets and Text size are not rows then. */
    toolsShown: Boolean = false,
): List<ChatMenuRow> = chatMenu(
    ui.pane, ui.isBubble,
    rename = { a.sheet(ChatSheet.Rename(ui.title)) },
    bubble = a::bubble, park = a::park,
    // Two taps in the sheet are the asking: no dialog after them.
    close = a::close,
    openInMain = a::openInMain,
    // The sheet asked for the second tap, so it stops at once: it never touches the composer's own armed Stop.
    stop = if (ui.busy && !ui.asleep) a::stopNow else null,
    secrets = if (ui.secretsOk && !toolsShown) ({ a.sheet(ChatSheet.Secrets) }) else null,
    secretGrants = ui.secretGrants,
    aside = if (ui.asideOk && !ui.asleep) ({ a.sheet(ChatSheet.Aside()) }) else null,
    plan = if (ui.chat.plan?.text?.isNotBlank() == true) ({ a.sheet(ChatSheet.Plan) }) else null,
    letClaude = if (ui.titleOffer && ui.pane?.collaborator == null) a::letClaudeName else null,
    pull = if (ui.runsOn != null) a::pullChanges else null,
    putBubbleAway = if (ui.isBubble) a::back else null,
    // Outside a workbench pane the chat has its own text size (the pane's A−/A+ applies inside one).
    textPx = textPx.takeIf { !toolsShown },
    setTextPx = setTextPx,
    planInfo = chatPlanState(ui)?.takeIf { it == DsPlanStatus.Planning && !pillShown }?.said,
    runsOn = ui.runsOn?.let(::chatRunsOnLine),
    worktree = ui.pane?.worktree?.tag?.ifEmpty { null }?.let { "Worktree $it" },
    context = ui.chat.context.takeIf { !toolsShown && !ui.asleep },
    agents = ({ a.sheet(ChatSheet.Agents(ChatAgentsList.AGENT)) }).takeIf { !toolsShown },
    agentsCount = ChatAgentsList.shown(ui.chat.agents, ChatAgentsList.AGENT).size,
    agentsRunning = ChatAgentsList.shown(ui.chat.agents, ChatAgentsList.AGENT).any(ChatAgentsList::running),
    tasks = ({ a.sheet(ChatSheet.Agents(ChatAgentsList.TASK)) }).takeIf { !toolsShown },
    tasksCount = ChatAgentsList.shown(ui.chat.agents, ChatAgentsList.TASK).size,
    tasksRunning = ChatAgentsList.shown(ui.chat.agents, ChatAgentsList.TASK).any(ChatAgentsList::running),
    scheduled = if (ui.asleep) null else a::schedule,
    scheduledCount = ui.schedule.items.size,
    enterSends = ui.enterSends.takeIf { !ui.asleep },
    toggleEnter = a::toggleEnter,
    session = ui.chat.sessionId.takeIf { it.isNotEmpty() }?.take(8),
    sessionCost = chatCostWords(ui.chat.totalCostUsd),
    copySession = a::copySessionId,
    icon = if (ui.iconsOk) ({ a.sheet(ChatSheet.Icon) }) else null,
)

/** Whether Enter sends: as the person set it ("send" / "newline"), else off on a phone and on wider (3.8). */
internal fun enterSendsPref(saved: String?, phone: Boolean): Boolean = when (saved) {
    "send" -> true
    "newline" -> false
    else -> !phone
}

/** The PC a chat runs on, for the sheet's info line (D23): "Runs on Studio PC · branch crundi/chat-1a2b", "· PC offline". */
internal fun chatRunsOnLine(pc: ChatPc): String = buildString {
    append("Runs on ").append(pc.name.ifEmpty { "a PC" })
    if (!pc.online) append(" \u00B7 PC offline")
    if (pc.branch.isNotEmpty()) append(" \u00B7 branch ").append(pc.branch)
}

/** The cost so far, under the sheet's Copy session id (3.8): "$0.4210 so far"; null before there is any. */
internal fun chatCostWords(cost: Double): String? =
    if (cost > 0) "$" + String.format(java.util.Locale.ROOT, "%.4f", cost) + " so far" else null

/** What Enter sends' row says under it: one line on every client and width, whatever the switch (agreed-chat-sheet-rows.md, F71). */
internal const val ENTER_SENDS_WORDS = "When off, Enter makes a new line"

/**
 * Whether the composer of a chat [width] wide has folded its send-key toggle away (under 588 of the composer, 3.7.6):
 * then "…" carries Enter sends. The composer stands in the chat's 820 column less its 8 each side and its hairlines.
 */
internal fun chatSendKeysFolded(width: androidx.compose.ui.unit.Dp): Boolean =
    !ComposerFolds(minOf(width, DsChatLog.MaxW) - DsDimens.S2 * 2 - DsDimens.Hairline * 2).sendKeys

/** The D10 info row's words: the session id's first 8 and the cost so far ("1a2b3c4d · $0.4210"); null without a session. */
internal fun chatSessionWords(sessionId: String, cost: Double): String? {
    if (sessionId.isEmpty()) return null
    val id = sessionId.take(8)
    return if (cost > 0) id + " \u00B7 $" + String.format(java.util.Locale.ROOT, "%.4f", cost) else id
}

/** The chat's plan state for its pill (the compact page's planTagFor): the plan's own status, else the pane's, then plan mode. */
internal fun chatPlanState(ui: ChatUi): DsPlanStatus? =
    dsPlanStatus(ui.chat.plan?.status?.ifEmpty { null } ?: ui.pane?.planStatus, ui.chat.permissionMode.ifEmpty { ui.pane?.permissionMode.orEmpty() })

/** Wider than a phone the chat's header draws the plan pill (the compact page's from 641, F334). */
@Composable
internal fun chatPillShown(): Boolean = LocalConfiguration.current.screenWidthDp > DsDimens.PhoneMaxWidth.value

/**
 * The plan panel (3.2.8), from the plan pill: a popover over the log, a sheet
 * on a phone. "Plan", the state in words, the plan as Markdown, Close.
 */
@Composable
internal fun ChatPlanPanel(ui: ChatUi, a: ChatActions, onClose: () -> Unit) {
    val plan = ui.chat.plan
    DsTheme {
        DsPopover(true, onClose, "Plan", Modifier.testTag("chat-plan"), description = planWords(plan?.status?.ifEmpty { null } ?: ui.pane?.planStatus), closeButton = false) {
            if (plan == null || plan.text.isBlank()) Text("There is no plan in this chat yet.", style = DsType.Desc, modifier = Modifier.padding(DsDimens.S2))
            else Column(Modifier.heightIn(max = DsDimens.ChatSheetListMaxH).verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S2)) {
                ChatEntryView(ChatEntry("plan", "assistant-text", text = plan.text), ui.chat.id, ui.open, a)
            }
            Row(Modifier.fillMaxWidth().padding(DsDimens.S2), horizontalArrangement = Arrangement.End) {
                DsButton("Close", onClose, small = true)
            }
        }
    }
}

/** The plan's state in words, under the panel's title. */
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
    val tint = if (pc.online) DsColors.Ok else DsColors.T3
    val pill = DsDimens.ShapePill
    Column(Modifier.fillMaxWidth().background(DsColors.Bg1)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Row(
                Modifier.weight(1f, fill = false).clip(pill).border(DsDimens.Hairline, DsColors.Line2, pill).padding(horizontal = DsDimens.PillPadH, vertical = DsDimens.S05),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(PcChipGap),
            ) {
                DsStatusDot(if (pc.online) DsDotKind.Ok else DsDotKind.Idle)
                CrundiIcon("hard-drive", size = DsDimens.IconRow, tint = DsColors.T3)
                Text(pc.badge, style = DsType.Pill.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (pc.branch.isNotEmpty()) Row(Modifier.weight(1f, fill = false), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                CrundiIcon("git-branch", size = DsDimens.IconRow, tint = DsColors.T3)
                Text(pc.branch, style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Box(Modifier.weight(1f))
            Row(
                Modifier.clip(DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl)
                    .clickable(enabled = sheet || !pulling, onClickLabel = if (sheet && busy) "See how far it is" else "Bring changes back", onClick = onPull).padding(horizontal = DsDimens.BtnPadHSm, vertical = DsDimens.S1),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
            ) {
                if (busy) Spinner(DsDimens.IconRow) else CrundiIcon("download", size = DsDimens.IconRow, tint = DsColors.T2)
                Text(if (sheet && busy) "Bringing back" else "Bring changes back", style = DsType.LabelSm.copy(color = if (busy && !sheet) DsColors.T3 else DsColors.T1), maxLines = 1)
            }
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
    }
}

/**
 * A sheet drawn over the screen (in the window, so screenshots see it). The same ways out as the chat's menu
 * (ChatMenuOverlay), however small the window (a bubble, card bc0daefd4fe05691): system back closes it and never the
 * bubble under it, and a strip of scrim at least [mv.obitech.crundi.ui.ds.dsSheetScrimTop] high is always left above and below it to tap.
 */
@Composable
fun SheetOverlay(onDismiss: () -> Unit, content: @Composable () -> Unit) {
    androidx.activity.compose.BackHandler(onBack = onDismiss)
    androidx.compose.foundation.layout.BoxWithConstraints(
        // Above the keyboard: a sheet with PIN boxes keeps its buttons in view while typing.
        Modifier.fillMaxSize().background(DsColors.Scrim).clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onDismiss).imePadding().padding(DsDimens.S4),
        contentAlignment = Alignment.Center,
    ) {
        val room = (maxHeight - (mv.obitech.crundi.ui.ds.dsSheetScrimTop() - DsDimens.S4) * 2).coerceAtLeast(0.dp)
        Box(Modifier.heightIn(max = room).clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}) { content() }
    }
}

private const val CLOSE_CHAT_WORDS = "Its Claude ends now. The conversation stays on the server and can be resumed from a new chat."

/** Rename chat and Close chat on the phone (F58): the design system's form sheet from the bottom (DsDialog there), not a card in the middle. */
@Composable
private fun ChatQuestionSheet(s: ChatSheet, ui: ChatUi, a: ChatActions) {
    val close = { a.sheet(null) }
    when (s) {
        is ChatSheet.Rename -> RenameChatSheet(
            s.value, { a.sheet(ChatSheet.Rename(it)) }, onSave = { a.rename(s.value); close() }, onDismiss = close,
            onLetClaude = if (ui.titleOffer) ({ close(); a.letClaudeName() }) else null,
        )
        ChatSheet.Close -> DsTheme {
            DsDialog(close, "Close chat", description = CLOSE_CHAT_WORDS, closeButton = false, phone = true) {
                DsAskButtons("Close chat", { close(); a.close() }, close, danger = true)
            }
        }
        else -> {}
    }
}

@Composable
private fun ChatSheetContent(s: ChatSheet, ui: ChatUi, a: ChatActions, wide: Boolean = false) {
    val close = { a.sheet(null) }
    when (s) {
        // Drawn as the design system's sheet (ChatMenuOverlay), never here.
        ChatSheet.Menu -> {}
        // Drawn in ChatScreen (ChatPlanPanel).
        ChatSheet.Plan -> {}
        // The composer's two sheets (ComposerSheets.kt).
        ChatSheet.Mode -> ModeSheet(ui, a, close)
        ChatSheet.Model -> ModelSheet(ui, a, close)
        is ChatSheet.Rename -> RenameCard(
            "chat", s.value, { a.sheet(ChatSheet.Rename(it)) }, onSave = { a.rename(s.value); close() }, onDismiss = close,
            onLetClaude = if (ui.titleOffer) ({ close(); a.letClaudeName() }) else null,
        )
        ChatSheet.Close -> DsTheme {
            DsDialogPanel("Close chat", close, description = CLOSE_CHAT_WORDS, closeButton = false) {
                DsAskButtons("Close chat", { close(); a.close() }, close, danger = true)
            }
        }
        // The lists and an agent's view are drawn in ChatScreen (ChatAgents.kt).
        is ChatSheet.Agents -> {}
        is ChatSheet.Agent -> {}
        is ChatSheet.Video -> {}
        ChatSheet.Secrets -> {}
        ChatSheet.Pull -> {}
        is ChatSheet.Aside -> {}
        ChatSheet.Icon -> {}
        // Drawn by ImageViewer, a gallery on the whole screen.
        is ChatSheet.Picture -> {}
    }
}

// ─── The route ───

/**
 * One chat, live. The same composable is the main window's chat screen and
 * the whole of a bubble (ChatActivity, `LocalHost.current.isBubble`): in a
 * bubble the back arrow closes the bubble and a menu item opens the chat in the app.
 */
@Composable
fun ChatRoute(chatId: String, card: String? = null) {
    if (card != null) { CompositionLocalProvider(LocalChatCard provides card) { ChatRoute(chatId) }; return }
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

/**
 * The factory card a chat opens at (a run's Waiting row pressed: the item's id or token): the Director's band
 * brings it into view, as its wait line does. Null: the chat opens as it always has.
 */
val LocalChatCard = androidx.compose.runtime.compositionLocalOf<String?> { null }

/** Counts presses that open the docked chat at [LocalChatCard]: each new value brings the card into view again. */
val LocalChatCardTick = androidx.compose.runtime.compositionLocalOf { 0 }

/** The route's state, with every change of the box's text kept in [ChatDrafts] the moment it is made. */
internal class DraftKept(private val state: MutableState<ChatUi>, private val composer: ChatDrafts.Composer) {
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
    // Enter sends: off by default on a phone, where Enter is the keyboard's new line (3.8); on by default wider.
    val phoneWide = LocalConfiguration.current.screenWidthDp <= DsDimens.PhoneMaxWidth.value
    // In a workbench pane the workbench resumes it (LocalPaneResume), so it keeps its slot under another id; what
    // the screen of the old id still had to do there (its box, a Peek send) comes to this one (known f).
    val paneResume = LocalPaneResume.current
    val paneCarry = remember(chatId) { paneResume?.take?.invoke(chatId) }
    val uiState = remember(chatId) {
        val carried = carry.draft.ifEmpty { paneCarry?.draft.orEmpty() }
        val start = carried.ifEmpty { composer.load() }
        if (carried.isNotEmpty()) composer.save(carried)
        if (paneCarry != null && paneCarry.from != chatId) drafts.Composer(paneCarry.from).forget()
        mutableStateOf(ChatUi(ChatState(chatId), isBubble = host.isBubble, enterSends = enterSendsPref(prefs.getString("enter", null), phoneWide), draft = start, error = carry.error))
    }
    val kept = remember(chatId) { DraftKept(uiState, composer) }
    var ui by kept
    DisposableEffect(chatId) { onDispose { composer.release() } }
    val scope = rememberCoroutineScope()
    val paneRow = server?.terminals?.firstOrNull { it.id == chatId }
    // The row as the state has it at this moment, for code that runs later than this composition.
    fun paneRowNow() = api.events.lastState?.terminals?.firstOrNull { it.id == chatId }
    // Its folder (a worktree's @ alias, F34) for its draft and scheduled messages; its picture is its project's.
    val project = chat.folder.ifEmpty { paneRow?.folder.orEmpty() }
    val home = chat.home.ifEmpty { paneRow?.project.orEmpty() }
    // Secrets pre-authorised for this chat: an owner's own chat, on a server that offers it.
    val secretsOk = ChatSecretPreauth.supported(shellData.capabilities) && server?.role != "collaborator" && paneRow?.collaborator == null
    val grants = rememberChatGrants(api, chatId, secretsOk)
    // Claude Code's own summaries (ChatSummaries.kt), on a server that makes them.
    val recapOk = ChatRecaps.supported(shellData.capabilities)
    // "Bring changes back" with the look first, progress and Cancel: a server that lists it; else the one-request way.
    val pullOk = WorkersApi.pullSupported(shellData.capabilities)
    val pullOpen = rememberPcPullOpen()
    val asideOk = ChatAside.supported(shellData.capabilities)
    val iconsOk = ChatsApi.Caps.ICONS in shellData.capabilities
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
    // A pane's header or sheet asking for one of this chat's sheets (its Agents, Commands, an agent's view).
    LaunchedEffect(chatId) {
        ChatSheetBus.opens.collect { (id, s) -> if (id == chatId) ui = ui.copy(sheet = s) }
    }
    // The rest a pane's sheet asks of it (Scheduled messages, Enter sends, Copy session id): the same as this chat's own rows.
    val askNow = remember(chatId) { arrayOfNulls<(ChatAsk) -> Unit>(1) }
    LaunchedEffect(chatId) {
        ChatAskBus.asks.collect { (id, what) -> if (id == chatId) askNow[0]?.invoke(what) }
    }
    // What a header drawn outside the chat reads (a workbench pane's frame: ChatHeads), written when it changed.
    val facts = ChatHeadFacts(chat.agents, chat.context, chat.sessionId, chat.totalCostUsd, ui.schedule.items.size, ui.enterSends)
    LaunchedEffect(chatId, facts) { ChatHeads.put(chatId, facts) }
    DisposableEffect(chatId) { onDispose { ChatHeads.drop(chatId) } }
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
    val view = ui.copy(chat = chat, pane = paneRow, inPane = inPane, projectIcon = shellData.projects.firstOrNull { it.alias == home }?.icon, panelDock = true, secretsOk = secretsOk, pullOk = pullOk, titleMine = TitleBy.marked(paneRow), titleOffer = TitleBy.offered(paneRow), secretGrants = ChatSecretPreauth.active(grants, System.currentTimeMillis()).size, recapOk = recapOk, asideOk = asideOk, iconsOk = iconsOk, voice = voiceUi.takeIf { voiceShown }, voiceLevels = voiceSession.levels)
    // A new chat (or one back under a new id) with nothing of its own takes the project's draft, unless another open chat has it.
    LaunchedEffect(project) { composer.attach(project, ui.draft)?.let { ui = ui.copy(draft = it) } }

    // The clock's list: loaded with the chat, again when a turn ends (turn-end
    // items go then), when the server says it changed, and every minute while the chat is on screen.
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
    // And at once when the server says the list changed (the stream's "schedule" event, 3.5); the poll stays.
    LaunchedEffect(chat.scheduleSeq) { if (chat.scheduleSeq > 0) loadSchedule() }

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
    // In a workbench pane the workbench resumes it (paneResume), so it keeps its slot under another id: the box
    // and the message go with the resume, for the screen of the new id to send ([paneCarry]).
    fun wakeServer(carry: PaneCarry? = null) =
        object : ChatSleep.Server {
            override suspend fun resume(id: String, mode: String): String {
                val pr = paneResume ?: return api.terminals.resume(id, mode)
                val now = pr.resume(id, mode, carry).ifEmpty { id }
                // Handed over: the screen of the new id sends it; this one, leaving with the old id, stops here.
                if (now != id && carry != null) throw CancellationException("Carried to $now")
                return now
            }
            override suspend fun awaitUp(id: String, timeoutMs: Long): Boolean {
                val up = withTimeoutOrNull(timeoutMs) { api.events.state.first { ChatSleep.up(it?.terminals, id) } } != null
                if (up) api.resyncChat(id)
                return up
            }
            override suspend fun send(id: String, text: String) = api.chats.send(id, text)
        }
    // What to do with how a wake or a carried send ended.
    fun woke(r: ChatSleep.Outcome, text: String?) {
        // The box is cleared only once the message is really sent, and only of that message.
        if (r is ChatSleep.Outcome.Sent) ui = ui.copy(
            draft = if (ui.draft.trim() == text) "" else ui.draft, sentSeq = ui.sentSeq + 1,
            retiredSuggestion = chat.suggestion?.let { it.uuid.ifEmpty { it.text } } ?: ui.retiredSuggestion,
            retiredRecap = chat.recap?.key ?: ui.retiredRecap,
        )
        if (r is ChatSleep.Outcome.Failed) ui = ui.copy(error = r.message)
    }
    // Come back under this id in a pane, with the old screen's message still to send: send it here once it is up.
    LaunchedEffect(chatId) {
        val c = paneCarry ?: return@LaunchedEffect
        if (c.send == null) return@LaunchedEffect
        ui = ui.copy(waking = c.mode, error = null)
        val r = try { ChatSleep.deliver(wakeServer(), chatId, c.send) } finally { ui = ui.copy(waking = null) }
        woke(r, c.send)
    }
    fun wakeChat(mode: String, text: String?, known: Boolean) {
        if (ui.waking != null) return
        ui = ui.copy(waking = mode, error = null, stopArmed = false)
        val carry = PaneCarry(ui.draft, text, mode, chatId)
        scope.launch {
            val r = try { ChatSleep.wake(wakeServer(carry), chatId, text, mode, known) } finally { ui = ui.copy(waking = null) }
            woke(r, text)
            if (r.id != chatId) { composer.forget(); onMoved(r.id, ChatCarry(ui.draft, ui.error)) }
        }
    }

    fun act(entry: String? = null, block: suspend () -> Unit) = scope.launch {
        ui = ui.copy(error = null, busyEntries = if (entry != null) ui.busyEntries + entry else ui.busyEntries)
        try { block() } catch (e: Exception) { ui = ui.copy(error = actError(e) { ChatSleep.idleError(paneRowNow()) }) }
        if (entry != null) ui = ui.copy(busyEntries = ui.busyEntries - entry)
    }

    // The answer lands in the sheet only if that question's sheet is still open; it is kept nowhere else.
    fun askAsideNow(question: String) {
        val q = question.trim()
        if (q.isEmpty()) return
        val asking = ChatSheet.Aside(question = q, asked = true)
        ui = ui.copy(sheet = asking)
        scope.launch {
            val done = try { asking.copy(answer = api.chats.aside(chatId, q)) } catch (e: Exception) { asking.copy(error = errorText(e)) }
            if (ui.sheet == asking) ui = ui.copy(sheet = done)
        }
    }

    // The composer's half of the actions (ComposerWiring.kt). Made each time, as the actions object below is.
    val wiringNow = remember(chatId) { arrayOfNulls<ComposerWiring>(1) }
    val wiring = ComposerWiring(
        kept, ctx, api, scope, chatId, project, { chat }, view, prefs, voiceSession, askMic,
        micAllowedNow = { micAllowed() }, paneRowNowOf = { paneRowNow() }, wakeChatOf = { m, t, k -> wakeChat(m, t, k) },
        actOf = { e, b -> act(e, b) }, loadScheduleOf = { loadSchedule() }, askAsideOf = { q -> askAsideNow(q) },
    ).also { wiringNow[0] = it }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        Pickers.active = false
        wiringNow[0]?.uploadUris?.invoke(uris)
    }
    wiring.picker = picker
    sendSpoken[0] = { wiring.sendText(it, fromBox = false) }

    val chatActions = object : ChatActions, ComposerActions by wiring, ScheduleActions by wiring {
        override fun setMode(mode: String) = wiring.setMode(mode)
        override fun setModel(model: String) = wiring.setModel(model)
        override fun stopNow() = wiring.stopNow()
        override fun back() { if (host.isBubble) host.close() else nav.back() }
        override fun sheet(s: ChatSheet?) { ui = ui.copy(sheet = s) }
        override fun toggle(id: String) { ui = ui.copy(open = if (id in ui.open) ui.open - id else ui.open + id) }
        override fun wake(mode: String) = wakeChat(mode, null, known = true)
        override fun openAgent(toolUseId: String) { ui = ui.copy(sheet = ChatSheet.Agent(toolUseId)) }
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
        override fun askAside(question: String) = askAsideNow(question)
        override fun dismissAgents() { act { api.chats.dismissAgents(chatId, all = true) } }
        override fun dismissAgents(ids: List<String>) { if (ids.isNotEmpty()) act { api.chats.dismissAgents(chatId, ids) } }
        override fun copySessionId() {
            val id = chat.sessionId.ifEmpty { return }
            (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as? android.content.ClipboardManager)?.setPrimaryClip(android.content.ClipData.newPlainText("Session id", id))
            ui = ui.copy(notice = "Session id copied")
        }
        override fun clearGoal() = wiring.sendText("/goal clear", fromBox = false)
        override fun openWaiting(w: ChatWaitingOn) {
            val to = chatWaitPlace(w, collaborator = server?.role == "collaborator") ?: return
            when {
                host.isBubble -> host.openInMain(to.path)
                to.area != null -> nav.area(to.area)
                to.route != null -> nav.open(to.route)
            }
        }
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
    }
    askNow[0] = { what ->
        when (what) {
            ChatAsk.Schedule -> chatActions.schedule()
            ChatAsk.ToggleEnter -> chatActions.toggleEnter()
            ChatAsk.CopySession -> chatActions.copySessionId()
        }
    }
    ChatScreen(view, chatActions, secretsSheet = { ChatSecretsRoute(api, chatId, grants) { ui = ui.copy(sheet = null) } },
        pullSheet = { PcPullRoute(api, chatId, view.runsOn?.name.orEmpty(), onOpen = pullOpen) { ui = ui.copy(sheet = null) } })
    // The sheet is shut and a pull is going (hidden, or started on another screen): its end is said here.
    PcPullFollow(api, chatId, on = pullOk && view.runsOn != null, pulling = view.runsOn?.pulling == true, pcName = view.runsOn?.name.orEmpty(), sheetOpen = ui.sheet is ChatSheet.Pull) { words, bad ->
        ui = if (bad) ui.copy(error = words) else ui.copy(notice = words)
    }
}

internal fun queryOf(path: String): Map<String, String?> = path.substringAfter('?', "").split('&').filter { it.isNotEmpty() }.associate {
    URLDecoder.decode(it.substringBefore('='), "UTF-8") to URLDecoder.decode(it.substringAfter('=', ""), "UTF-8")
}

internal fun nameAndSize(ctx: Context, u: Uri): Pair<String, Long> {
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
    DsTheme {
        DsDialog(onDismiss, bare.substringAfterLast('/').ifEmpty { bare }) {
            // What Claude wrote, as it wrote it; the full path is only for opening.
            Text(path, style = DsChatLog.CodeText.copy(color = DsColors.T3), modifier = Modifier.padding(horizontal = DsDimens.S2, vertical = DsDimens.S05))
            // Over the chat, which stays as it is underneath.
            DsSheetRow("file", "Open", { onDismiss(); onOpen(full) })
            // Copy text: exactly what Claude wrote. Copy path: the full path worked out from it.
            DsSheetRow("copy", "Copy text", {
                clipboard.setText(AnnotatedString(path)); onDismiss()
                Toast.makeText(ctx, "Text copied", Toast.LENGTH_SHORT).show()
            })
            if (full != path) DsSheetRow("copy", "Copy path", {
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
    DsTheme {
        DsDialog(onDismiss, name) {
            Text(url, style = DsChatLog.CodeText.copy(color = DsColors.T3), maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = DsDimens.S2, vertical = DsDimens.S05))
            DsSheetRow("external-link", "Open", { onDismiss(); host.openExternal(url) })
            DsSheetRow("copy", "Copy link", {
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
    DsTheme {
        DsDialog(onDismiss, "Code") {
            Text(code, style = DsChatLog.CodeText, maxLines = 6, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = DsDimens.S2, vertical = DsDimens.S1))
            DsSheetRow("copy", "Copy", {
                clipboard.setText(AnnotatedString(code)); onDismiss()
                Toast.makeText(ctx, "Copied", Toast.LENGTH_SHORT).show()
            })
        }
    }
}

// ─── Its own sizes ───

/** Between a PC chat's mark and its words. */
private val PcChipGap = 5.dp
