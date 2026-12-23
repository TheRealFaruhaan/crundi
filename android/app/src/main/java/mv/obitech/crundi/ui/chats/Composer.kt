package mv.obitech.crundi.ui.chats

import android.view.HapticFeedbackConstants
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import mv.obitech.crundi.api.model.ChatBypass
import mv.obitech.crundi.api.model.ChatContext
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.api.model.ChatModel
import mv.obitech.crundi.api.model.ChatSuggestion
import mv.obitech.crundi.api.model.PendingInjection
import mv.obitech.crundi.api.model.SlashCommand
import mv.obitech.crundi.ui.ds.DsArmedClose
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsContextMeter
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.ds.DsRecorder
import mv.obitech.crundi.ui.ds.DsSendKeyToggle
import mv.obitech.crundi.ui.ds.DsSelectPill
import mv.obitech.crundi.ui.ds.DsSplitButton
import mv.obitech.crundi.ui.icons.IconPaths
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

// ─── Permission modes (build spec 3, 3.4) ─────────────────────────────────

/**
 * A permission mode as the menu shows it: Claude Code's six, with the
 * design's names, the pill's short label under 502 (O1), the mode's icon and
 * Claude Code's own words for what it does.
 */
data class PermMode(val key: String, val name: String, val short: String, val icon: String, val desc: String)

/** Don't ask's icon: the set's `slash`, or the same drawing under its older name until the icons are generated again. */
internal val SLASH_ICON: String get() = if (IconPaths.all.containsKey("slash")) "slash" else "ban"

/** The five modes a running chat can always switch between, in the menu's order (keys 1 to 5). */
val PERM_MODES = listOf(
    PermMode("default", "Manual", "Ask", "shield", "Asks before edits and most commands"),
    PermMode("acceptEdits", "Accept edits", "Edits", "pencil", "Edits and deletes project files without asking"),
    PermMode("plan", "Plan", "Plan", "list", "Explores and presents a plan before editing"),
    PermMode("auto", "Auto", "Auto", "zap", "Runs what it judges lower-risk, blocks the rest, rarely asks"),
    PermMode("dontAsk", "Don't ask", "Don't ask", SLASH_ICON, "Never asks. Anything not already allowed is refused."),
)

/** Bypass checks (key 6): after a separator, unavailable with the server's reason where it cannot be chosen. */
val BYPASS_MODE = PermMode("bypassPermissions", "Bypass checks", "Bypass", "shield-alert", "Claude never pauses, even for unsafe actions")

/** The mode by its wire name (Claude Code answers "default" for Manual); an unknown one reads as Manual. */
fun permMode(key: String): PermMode = PERM_MODES.firstOrNull { it.key == key } ?: if (key == "bypassPermissions") BYPASS_MODE else PERM_MODES[0]

/** All six, in the menu's order. */
val ALL_MODES get() = PERM_MODES + BYPASS_MODE

/**
 * Why Bypass checks cannot be chosen in this chat, or null when it can: the
 * server's words ([bypass] why: run as root, a collaborator's chat), or on a
 * server without "chat-launch-bypass" that it cannot switch a running chat.
 */
fun bypassUnavailable(bypass: ChatBypass?, launchBypass: Boolean): String? = when {
    !launchBypass -> "This server cannot switch to it in a running chat"
    bypass == null -> "This server cannot switch to it in a running chat"
    bypass.ok -> null
    else -> bypass.why.ifEmpty { "This chat was started without the bypass option. Start a new chat to use it" }
}

/** "New chats start in Manual", or as Claude Code's own setting when no default is stored. */
fun defaultModeWords(stored: String): String = if (stored.isEmpty()) "New chats start as Claude Code's own setting" else "New chats start in " + permMode(stored).name

// ─── Folds by the composer's own width (1.3) ──────────────────────────────

/**
 * What the composer bar gives up as it narrows, measured on the composer
 * itself (the web's `@container cc-bar`): under 588 the send-key hint; under
 * 502 the context meter and the permission pill's short label; under 367 the
 * model's family alone; under 345 the permission pill's icon alone; under
 * 318 no chevron on the model pill. Voice, Stop and Send never move.
 */
@Immutable
data class ComposerFolds(val width: Dp) {
    val sendKeys get() = width >= SendKeysFrom
    val context get() = width >= WordsFrom
    val shortMode get() = width < WordsFrom
    val modelFamily get() = width < ModelNameFrom
    val modeIconOnly get() = width < ModeWordFrom
    val modelChevron get() = width >= ModelChevronFrom
}

// ─── What the composer holds of its own ───────────────────────────────────

/** The composer's menus and sheets (3.4 to 3.6). */
enum class ComposerMenu { Mode, Model, Effort, Autocompact, SendLater, SendLaterPick }

/**
 * An upload that did not go (U1 to U3): the file's [name], the one [line]
 * the alert says (UploadWords), and the file itself ([uri]) kept while the
 * line shows, for Retry.
 */
data class UploadFailure(val name: String, val line: String, val uri: android.net.Uri?)

/**
 * The alert line's comings and goings (3.3.6, U1 to U5), as the chat's
 * wiring makes them: an upload that failed is one line from UploadWords
 * with its file kept; a good upload or a message that went clears it (and
 * any other alert); Retry takes the same file again. Leaving the chat drops
 * the chat's state, the line with it.
 */
object UploadAlert {
    fun failed(ui: ChatUi, name: String, e: Throwable, uri: android.net.Uri?): ChatUi {
        // The server's refusal by its status, not reaching it as the connection, a file that cannot be read in its own words.
        return ui.copy(composer = ui.composer.copy(failed = UploadFailure(name, UploadWords.line(name, e), uri)))
    }

    fun noProject(ui: ChatUi, name: String): ChatUi =
        ui.copy(composer = ui.composer.copy(failed = UploadFailure(name, UploadWords.line(name, 0, "", noProject = true), null)))

    fun cleared(ui: ChatUi): ChatUi = ui.copy(error = null, composer = ui.composer.copy(failed = null))

    /** Retry: the line goes and the same file is uploaded again; nothing when there is no file to retry. */
    fun retry(ui: ChatUi): Pair<ChatUi, android.net.Uri?> {
        val uri = ui.composer.failed?.uri ?: return ui to null
        return ui.copy(composer = ui.composer.copy(failed = null)) to uri
    }
}

/**
 * The composer's own state, kept with the chat's (ChatUi.composer): the menu
 * open, the upload that failed, the scheduled message being edited, and what
 * was loaded for the menus (the plan's models, the defaults for new chats,
 * this chat's scheduled messages).
 */
data class ComposerUi(
    val menu: ComposerMenu? = null,
    val failed: UploadFailure? = null,
    /** A scheduled message put in the box by Edit, while the box holds it (ScheduledEdit): cancelled once it is sent or its replacement saved. */
    val editing: mv.obitech.crundi.api.model.ChatScheduleItem? = null,
    /** What was in the box before Edit, kept aside: it comes back once the edit is over and the box is empty. */
    val editDraft: String = "",
    /** GET /api/chat-models; null until loaded (or without "chat-models"). */
    val models: List<ChatModel>? = null,
    /** GET /api/chat-defaults; null until loaded (or without "chat-defaults", or a collaborator). */
    val defaults: ChatDefaults? = null,
    /** This chat's waiting messages (the dashed rows above the box). */
    val mine: List<Scheduled> = emptyList(),
    /** The project's list with each message's chat, for the Scheduled messages list. */
    val all: List<Scheduled>? = null,
    /** An auto-compact pick the server answered "turn-end" for, and the chat's autocompactSeq then (AutocompactWords.pending). */
    val pendingAutocompact: String = "",
    val pendingAutocompactSeq: Int = 0,
    /** A typed /autocompact the server holds for the turn's end ("/autocompact 500k"), and the chat's autocompactSeq then (AutocompactWords.held). */
    val held: String = "",
    val heldSeq: Int = 0,
)

/** A file going up to the server for the message, keyed by its own [id] (two files may share a name). */
data class UploadUi(val name: String, val fraction: Float, val id: Long = 0L)

/** Commands matching what is typed after "/", prefix matches first, at most 40 (3.3.3). */
fun slashMatches(draft: String, commands: List<SlashCommand>): List<SlashCommand> {
    if (!draft.startsWith("/") || draft.contains(' ') || draft.contains('\n')) return emptyList()
    val q = draft.drop(1).lowercase()
    return (commands.filter { it.name.lowercase().startsWith(q) } + commands.filter { !it.name.lowercase().startsWith(q) && it.name.lowercase().contains(q) && q.isNotEmpty() }).take(40)
}

/** The box's placeholder (O2, D11); a factory's Director chat says who reads it (UAT F3, the same words on every client). */
fun composerPlaceholder(busy: Boolean, ended: Boolean, director: Boolean = false): String = when {
    ended -> "Session ended"
    director && busy -> "Message the Director. It reads it after this step"
    director -> "Message the Director"
    busy -> "Queue a message, it goes in after this step"
    else -> "Message Claude"
}

/** What the composer's controls do. */
interface ComposerActions {
    fun draft(text: String) {}
    fun send() {}
    fun stop() {}
    fun attach() {}
    /** Pictures pasted from the keyboard or the clipboard: upload them like attachments. */
    fun pasteImages(uris: List<android.net.Uri>) {}
    /** Opens the permission mode menu (the pill, or from elsewhere). */
    fun modeSheet() {}
    /** Opens the model menu (the pill, or the phone sheet's Context row). */
    fun modelSheet() {}
    fun recall(p: PendingInjection) {}
    fun useSuggestion(s: ChatSuggestion) {}
    fun dismissSuggestion() {}
    fun agents() {}
    fun tasks() {}
    /** Swap what the keyboard's Enter does: send, or a new line. */
    fun toggleEnter() {}
    /**
     * The mic (ChatVoice): the finger went down, is still down after
     * [ChatVoice.HOLD_MS], slid [progress] of the way to Cancel, came up
     * after [heldMs] ([overCancel]: over Cancel, so nothing is sent).
     */
    fun voicePress() {}
    fun voiceHold() {}
    fun voiceDrag(progress: Float) {}
    fun voiceRelease(heldMs: Long, overCancel: Boolean) {}
    /** Voice mode on or off without the gesture (TalkBack's double tap). */
    fun voiceToggle() {}
    /** Voice mode: send what has been heard so far, now (the mic as a send button, TalkBack's double tap). */
    fun voiceSendNow() {}
    /** Cancel tapped: drop the words being heard; with none, voice mode off. */
    fun voiceCancel() {}
    /** Done (O9): stop listening and leave the words in the box to edit. */
    fun voiceDone() {}
    fun voiceOff() {}
    /** "Cru is listening. Switch to this chat?" answered. */
    fun voiceSwitch(yes: Boolean) {}

    // ─── Phase 3 (build spec 3, 3.3 to 3.6) ───

    /** The composer is on screen: load what its menus need, as far as the server [caps] allow ([owner]: not a collaborator). */
    fun composerStart(caps: Set<String>, owner: Boolean) {}
    /** Open a menu, or close it (null). */
    fun composerMenu(menu: ComposerMenu?) {}
    /** A permission mode chosen in the menu: sent at once, also while working. */
    fun permissionMode(mode: String) {}
    /** "Use as default for new chats": this chat's mode becomes the default. */
    fun useModeAsDefault() {}
    /** A model chosen (its alias, as GET /api/chat-models names it). */
    fun chooseModel(id: String) {}
    fun chooseEffort(level: String) {}
    fun chooseUltracode(on: Boolean) {}
    /** "auto" or a size in tokens: at once through /autocompact on a server with "chat-autocompact-live", else from the next start. */
    fun chooseAutocompact(window: String) {}
    /** Send later: the box's text, at one of the menu's times; Pick opens the date and time (ComposerMenu.SendLaterPick). */
    fun sendLater(choice: SendLaterChoice) {}
    /** Send later at a moment picked there. */
    fun sendLaterAt(at: Long) {}
    /** A scheduled row's Edit: its text back in the box, and Send later open. */
    fun editScheduled(item: mv.obitech.crundi.api.model.ChatScheduleItem) {}
    /** Retry the upload that failed, with the same file. */
    fun uploadRetry() {}
    /** The alert line's X (or a swipe): it goes. */
    fun alertDismiss() {}
}

/**
 * What the bar shows of the chat and the server, beside the box's own
 * state: the mode and whether Bypass can be chosen, the model and its
 * effort, Ultracode and auto-compact, the context, the server's
 * capabilities, the defaults for new chats and the plan's models.
 */
@Immutable
data class ComposerInfo(
    val mode: String = "default",
    val bypass: ChatBypass? = null,
    val caps: Set<String> = emptySet(),
    /** Not a collaborator: "Use as default" is the owner's. */
    val owner: Boolean = true,
    val defaults: ChatDefaults? = null,
    /** The model as the chat names it ("opus", "claude-opus-5-5", "Opus 5.5"). */
    val model: String = "",
    val modelId: String = "",
    val models: List<ChatModel>? = null,
    val effort: String = "",
    val perTurnEffort: Boolean? = null,
    val ultracode: Boolean = false,
    val ultracodeAvailable: Boolean? = null,
    val autocompact: String = "",
    val context: ChatContext? = null,
    /** An auto-compact pick held until the running turn ends (build spec 4, D4): "auto" or a size's digits, "" none. */
    val pendingAutocompact: String = "",
    /** The chat's Claude has ended (not asleep): the live Auto-compact row says so. */
    val ended: Boolean = false,
    /** Send later's "When the usage limit resets" needs the limit warmer on. */
    val limitWarmup: Boolean = true,
    /** A factory run's Director chat: the box's placeholder names the Director. */
    val director: Boolean = false,
) {
    fun has(cap: String) = cap in caps
}

/**
 * The chat's composer as the chat screen draws it (ChatScreen): the bar,
 * what sits above the box, the menus and sheets, from the chat's [ui]. It
 * loads what the menus need when it comes on screen (actions.composerStart).
 */
@Composable
fun ChatComposer(ui: ChatUi, actions: ChatActions, modifier: Modifier = Modifier) {
    val services = LocalAppServices.current
    val shell by services.shell.state.collectAsStateWithLifecycle()
    val server by services.api.events.state.collectAsStateWithLifecycle(initialValue = services.api.events.lastState)
    val caps = shell.capabilities
    val owner = server?.role != "collaborator"
    val c = ui.chat
    val asleep = ui.asleep
    // Again when a turn starts or ends and when the project's list changes: this chat's scheduled rows follow.
    LaunchedEffect(c.id, caps, owner, c.state, ui.schedule.items) { actions.composerStart(caps, owner) }
    val info = ComposerInfo(
        mode = c.permissionMode.ifEmpty { if (c.skipPermissions) "bypassPermissions" else "default" },
        bypass = c.bypass, caps = caps, owner = owner, defaults = ui.composer.defaults,
        model = c.model, modelId = c.modelId, models = ui.composer.models,
        effort = c.effort, perTurnEffort = c.perTurnEffort, ultracode = c.ultracode, ultracodeAvailable = c.ultracodeAvailable,
        autocompact = c.autocompact, context = c.context, limitWarmup = ui.schedule.limitWarmup,
        pendingAutocompact = AutocompactWords.pending(c, ui.composer), ended = c.exited && !asleep,
        director = (c.factory ?: ui.pane?.factory)?.role == "manager",
    )
    Composer(
        ui.draft, actions, modifier,
        info = info,
        busy = ui.busy && !asleep, ended = c.exited && !asleep, canSend = ui.waking == null, stopArmed = ui.stopArmed,
        commands = ChatAside.commands(c.slashCommands, ui.asideOk), pending = ui.pending, held = AutocompactWords.held(c, ui.composer), uploads = ui.uploads,
        alert = ui.composer.failed?.line ?: ui.error, retry = ui.composer.failed != null && ui.composer.failed.uri != null,
        scheduled = ui.composer.mine, menu = ui.composer.menu, editing = ui.composer.editing != null,
        enterSends = ui.enterSends, voice = ui.voice.takeIf { !asleep }, voiceLevels = ui.voiceLevels,
        onScheduledList = actions::schedule, onScheduledCancel = actions::scheduleCancel,
    )
}

/**
 * The bottom of a chat (build spec 3, 3.3): above the box, in this order
 * when shown, what is queued, this chat's scheduled messages, the voice
 * line, uploads, the alert line and the slash list; then the composer box,
 * the field (or the recorder) over its bar: Attach, the permission pill, the
 * model pill, the context meter, then the send-key toggle, Voice, Stop while
 * working, and the split Send with Send later. The bar folds by the
 * composer's own width ([ComposerFolds]). Nothing in it moves on its own:
 * the recorder's timer ticks only while recording.
 */
@Composable
fun Composer(
    draft: String,
    actions: ComposerActions,
    modifier: Modifier = Modifier,
    info: ComposerInfo = ComposerInfo(),
    busy: Boolean = false,
    ended: Boolean = false,
    /** False while something must finish before Send can go again (a sleeping chat being woken). */
    canSend: Boolean = true,
    stopArmed: Boolean = false,
    commands: List<SlashCommand> = emptyList(),
    pending: List<PendingInjection> = emptyList(),
    /** A typed /autocompact held for the turn's end ("/autocompact 500k"), "" none: one row in the queued style (HeldRow). */
    held: String = "",
    uploads: List<UploadUi> = emptyList(),
    /** The alert line's words (an upload that failed, a message that did not go), or null. */
    alert: String? = null,
    /** The alert is an upload that can be tried again with the same file. */
    retry: Boolean = false,
    /** This chat's waiting messages. */
    scheduled: List<Scheduled> = emptyList(),
    menu: ComposerMenu? = null,
    /** A scheduled message is being edited (Send later saves its replacement). */
    editing: Boolean = false,
    /** Enter sends (the keyboard's action key is Send) or makes a new line. */
    enterSends: Boolean = true,
    /** The mic and what it hears (ChatVoice); null hides it (an older server, no voice key, a collaborator). */
    voice: ChatVoiceUi? = null,
    /** The mic's last levels (ChatVoiceSession.levels), for the recorder's bars. */
    voiceLevels: StateFlow<List<Float>>? = null,
    /** "and 2 more": the project's Scheduled messages list. */
    onScheduledList: () -> Unit = {},
    onScheduledCancel: (mv.obitech.crundi.api.model.ChatScheduleItem) -> Unit = {},
) {
    DsTheme {
        Column(
            modifier.fillMaxWidth().padding(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S2),
            verticalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) {
            for (p in pending) QueueRow(p) { actions.recall(p) }
            if (held.isNotEmpty()) HeldRow(held)
            ScheduledRows(scheduled, onEdit = { actions.editScheduled(it.item) }, onCancel = { onScheduledCancel(it.item) }, onMore = onScheduledList)
            if (voice != null && voice.askSwitch) SwitchPrompt(actions)
            if (voice != null) VoiceLine(voice)
            for (u in uploads) UploadRow(u)
            if (alert != null) DsAlertLine(alert, actions::alertDismiss, actionLabel = if (retry) "Retry" else null, onAction = if (retry) actions::uploadRetry else null)
            val matches = slashMatches(draft, commands)
            if (matches.isNotEmpty()) SlashList(matches) { actions.draft("/" + it.name + " ") }
            BoxWithConstraints(Modifier.fillMaxWidth()) {
                val folds = ComposerFolds(maxWidth - DsDimens.Hairline * 2)
                ComposerBox(draft, actions, info, folds, busy, ended, canSend, stopArmed, pending, uploads, menu, editing, enterSends, voice, voiceLevels)
            }
        }
    }
}

/** The box and its bar, at the composer's width. */
@Composable
private fun ComposerBox(
    draft: String, actions: ComposerActions, info: ComposerInfo, folds: ComposerFolds,
    busy: Boolean, ended: Boolean, canSend: Boolean, stopArmed: Boolean,
    pending: List<PendingInjection>, uploads: List<UploadUi>, menu: ComposerMenu?, editing: Boolean, enterSends: Boolean,
    voice: ChatVoiceUi?, voiceLevels: StateFlow<List<Float>>?,
) {
    val recording = voice?.recording == true
    val geo = remember { VoiceGeometry() }
    val close = { actions.composerMenu(null) }
    ComposerField(
        draft, actions::draft,
        placeholder = composerPlaceholder(busy, ended, info.director),
        enabled = !ended,
        enterSends = enterSends,
        onSend = actions::send,
        onImages = actions::pasteImages,
        onRecall = pending.firstOrNull { it.state == "queued" }?.let { p -> { actions.recall(p) } },
        recorder = if (recording && voice != null) ({ Recorder(voice, voiceLevels, actions, geo) }) else null,
        modifier = Modifier.fillMaxWidth(),
    ) {
        // The left group gives way first (the model's name ellipsises); Voice, Stop and Send never move.
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.ComposerBarGap)) {
            DsIconButton("paperclip", "Attach a file (uploads to crundi_attachments)", actions::attach, enabled = !ended && uploads.isEmpty())
            Box {
                ModePill(info, folds, open = menu == ComposerMenu.Mode, enabled = !ended) { actions.composerMenu(ComposerMenu.Mode) }
                ModeMenu(menu == ComposerMenu.Mode, info, actions, close)
            }
            Box(Modifier.weight(1f, fill = false)) {
                ModelPill(info, folds, open = menu in MODEL_MENUS, enabled = !ended) { actions.composerMenu(ComposerMenu.Model) }
                ModelMenu(menu, info, busy, actions, close)
            }
            val ctx = info.context
            if (folds.context && ctx != null && (ctx.tokens > 0 || ctx.window > 0)) DsContextMeter(ctx.tokens, ctx.window, ctx.compactAt, raisedFrom = ctx.raisedFrom)
        }
        if (folds.sendKeys) DsSendKeyToggle(enterSends, actions::toggleEnter)
        if (voice != null) MicButton(voice, actions, enabled = !ended, geo)
        if (busy) StopButton(stopArmed, actions::stop)
        Box {
            DsSplitButton(
                if (busy) "layers" else "arrow-up",
                if (busy) "Queue: it goes in after this step" else "Send",
                actions::send,
                moreLabel = "Send later",
                onMore = { actions.composerMenu(ComposerMenu.SendLater) },
                open = menu == ComposerMenu.SendLater || menu == ComposerMenu.SendLaterPick,
                enabled = !ended,
                // One off-white fill even with nothing written, as the web's (OWNER-2): Send with an empty box does nothing (actions.send).
                mainEnabled = canSend,
            )
            SendLaterMenu(menu == ComposerMenu.SendLater, draft, info.limitWarmup, editing, actions, close)
            if (menu == ComposerMenu.SendLaterPick) SendLaterPick(actions, close)
        }
    }
}

/** The model menu and its two sub-choices, which open in its place. */
internal val MODEL_MENUS = setOf(ComposerMenu.Model, ComposerMenu.Effort, ComposerMenu.Autocompact)

// ─── The pills ────────────────────────────────────────────────────────────

/** The permission pill (3.4): the mode's icon and name, its short label under 502, the icon alone under 345. */
@Composable
private fun ModePill(info: ComposerInfo, folds: ComposerFolds, open: Boolean, enabled: Boolean, onClick: () -> Unit) {
    val m = permMode(info.mode)
    val bypass = m.key == BYPASS_MODE.key
    DsSelectPill(
        text = when { folds.modeIconOnly -> null; folds.shortMode -> m.short; else -> m.name },
        onClick = onClick, icon = m.icon, open = open, enabled = enabled,
        iconTint = if (bypass) DsColors.Bad else DsColors.T2,
        label = "Permission mode: ${m.name}. Change",
    )
}

/** The model pill (3.6): the model's name (O6), the family alone under 367, no chevron under 318. */
@Composable
private fun ModelPill(info: ComposerInfo, folds: ComposerFolds, open: Boolean, enabled: Boolean, onClick: () -> Unit) {
    val name = ModelWords.name(info.model, info.modelId, info.models)
    if (name.isEmpty()) return
    DsSelectPill(
        text = if (folds.modelFamily) ModelWords.family(name) else name,
        onClick = onClick, open = open, enabled = enabled, chevron = folds.modelChevron,
        label = ModelWords.title(name, info.effort, info.ultracode) + ". Change the model",
    )
}

// ─── Stop ─────────────────────────────────────────────────────────────────

/**
 * Stop (3.3.4): the stop icon button, "Stop this turn (press twice)". The
 * first press arms it for 3 s (the word "Sure?" alone, 12 / 500 in --bad on
 * --bad-dim: the shared armed look, DsArmedClose); the second stops the turn.
 */
@Composable
private fun StopButton(armed: Boolean, onClick: () -> Unit) {
    if (!armed) {
        DsIconButton("stop", "Stop this turn (press twice)", onClick)
        return
    }
    DsArmedClose(onClick, "Stop: press again to be sure")
}

// ─── Voice ────────────────────────────────────────────────────────────────

/** Where the mic started and where the recorder's Cancel is (root px), for sliding onto Cancel. */
private class VoiceGeometry { var mic = Offset.Zero; var cancel = Offset.Unspecified }

/**
 * Voice (3.3.5): the mic icon button, on while voice mode is. A tap turns
 * voice mode on, a hold of [ChatVoice.HOLD_MS] is push to talk (let go to
 * send; slide onto the recorder's Cancel to send nothing). While voice mode
 * records, a tap sends what has been heard so far. The press is decided
 * here, by time and place; what it means is ChatVoice's.
 */
@Composable
private fun MicButton(voice: ChatVoiceUi, actions: ComposerActions, enabled: Boolean, geo: VoiceGeometry) {
    val act by rememberUpdatedState(actions)
    val view = LocalView.current
    val holding = voice.mode == ChatVoiceUi.Mode.Holding
    val on = voice.mode == ChatVoiceUi.Mode.On
    Box(
        Modifier
            .onGloballyPositioned { c -> geo.mic = c.boundsInRoot().center }
            .semantics(mergeDescendants = true) {
                contentDescription = if (voice.recording) "Send what I said" else ChatVoice.LABEL
                role = Role.Button
                stateDescription = when { holding -> "Listening while held"; on -> "Voice mode on"; else -> "Voice mode off" }
                if (!enabled) disabled()
                else if (on) {
                    onClick(label = "Send what I said") { act.voiceSendNow(); true }
                    customActions = listOf(CustomAccessibilityAction("Turn voice mode off") { act.voiceOff(); true })
                } else onClick(label = "Turn voice mode on") { act.voiceToggle(); true }
            },
    ) {
        // 3.3.5: the mic stays the mic, lit while voice is on; a tap while recording still sends what was heard.
        DsIconButton("mic", ChatVoice.LABEL, {}, Modifier.clearAndSetSemantics { }, on = voice.lit, enabled = enabled)
        // The gesture over the button: a tap, a hold, and a slide onto Cancel.
        if (enabled) Box(Modifier.matchParentSize().pointerInput(Unit) {
            awaitEachGesture {
                val down = awaitFirstDown()
                val t0 = System.currentTimeMillis()
                act.voicePress()
                var held = false
                var over = false
                var last = 0f
                val start = geo.mic
                val origin = geo.mic - Offset(size.width / 2f, size.height / 2f)
                while (true) {
                    val ev = if (held) awaitPointerEvent()
                    else withTimeoutOrNull((ChatVoice.HOLD_MS - (System.currentTimeMillis() - t0)).coerceAtLeast(1)) { awaitPointerEvent() }
                    if (ev == null) {
                        held = true
                        view.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
                        act.voiceHold()
                        continue
                    }
                    val c = ev.changes.firstOrNull { it.id == down.id } ?: break
                    if (!c.pressed) { c.consume(); break }
                    if (held && geo.cancel != Offset.Unspecified) {
                        val p = VoiceSlide.progress(origin + c.position, start, geo.cancel)
                        val now = ChatVoice.overCancel(p)
                        if (now && !over) view.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                        over = now
                        if (kotlin.math.abs(p - last) >= 0.04f || ChatVoice.overCancel(last) != now) { last = p; act.voiceDrag(p) }
                    }
                    c.consume()
                }
                act.voiceRelease(System.currentTimeMillis() - t0, over)
            }
        })
    }
}

/** How far a held finger has slid from the mic toward the recorder's Cancel, 0 to 1, in either direction on the screen. */
object VoiceSlide {
    fun progress(finger: Offset, start: Offset, cancel: Offset): Float {
        val whole = (cancel - start).getDistance()
        if (whole <= 0f) return 0f
        return (1f - (cancel - finger).getDistance() / whole).coerceIn(0f, 1f)
    }
}

/**
 * The recorder in the field's place (DsRecorder): the time (once a second,
 * only while recording), five bars from the mic's levels (drawn again only
 * when a level changes: still in silence), what has been heard, Cancel and
 * Done. While a hold slides toward Cancel the words say so.
 */
@Composable
private fun Recorder(voice: ChatVoiceUi, levels: StateFlow<List<Float>>?, actions: ComposerActions, geo: VoiceGeometry) {
    val inspecting = LocalInspectionMode.current
    // Right from the first frame (the time it has run so far), then once a second while it records.
    var seconds by remember(voice.since) { mutableIntStateOf(if (voice.since <= 0L) 0 else ((System.currentTimeMillis() - voice.since) / 1000).toInt().coerceAtLeast(0)) }
    LaunchedEffect(voice.since) {
        if (voice.since <= 0L) { seconds = 0; return@LaunchedEffect }
        while (true) {
            val ms = System.currentTimeMillis() - voice.since
            seconds = (ms / 1000).toInt().coerceAtLeast(0)
            if (inspecting) break
            delay(1000 - ms.mod(1000L))
        }
    }
    var five by remember { mutableStateOf(List(DsDimens.RecBars) { 0f }) }
    LaunchedEffect(levels) {
        levels?.map { RecorderBars.of(it) }?.distinctUntilChanged()?.collect { five = it }
    }
    val words = when {
        voice.overCancel -> "Let go to cancel"
        voice.mode == ChatVoiceUi.Mode.Finishing -> voice.transcript.ifBlank { "Sending…" }
        voice.transcript.isNotBlank() -> voice.transcript
        voice.speaking -> "Claude is speaking…"
        voice.connecting -> "Starting the microphone…"
        voice.mode == ChatVoiceUi.Mode.Holding -> "Slide onto Cancel to send nothing"
        else -> "Listening…"
    }
    // Where Cancel is, as DsRecorder places it: for sliding onto it.
    DisposableEffect(Unit) { onDispose { geo.cancel = Offset.Unspecified } }
    DsRecorder(
        seconds, five, words, onCancel = actions::voiceCancel, onDone = actions::voiceDone,
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        onCancelPlaced = { geo.cancel = it.center },
    )
}

/** The recorder's five bars from the mic's levels: the newest five, in eighths, so silence draws nothing new. */
object RecorderBars {
    fun of(levels: List<Float>): List<Float> {
        val five = levels.takeLast(DsDimens.RecBars).map { (it.coerceIn(0f, 1f) * 8f).toInt() / 8f }
        return List(DsDimens.RecBars - five.size) { 0f } + five
    }
}

/**
 * The voice line above the box (cc-vline): what voice mode hears live while
 * it is on and not recording into the box, that Claude is speaking, that it
 * waits for Cru, or a note. Nothing pulses.
 */
@Composable
private fun VoiceLine(voice: ChatVoiceUi) {
    if (voice.recording && voice.note == null) return
    val words = when {
        voice.mode == ChatVoiceUi.Mode.Paused -> ChatVoice.PAUSED_FOR_CRU
        voice.note != null -> voice.note
        voice.speaking -> "Claude is speaking…"
        voice.connecting -> "Starting the microphone…"
        voice.interim.isNotEmpty() -> voice.interim
        voice.lit -> "Listening…"
        else -> return
    }
    Row(
        Modifier.fillMaxWidth().heightIn(min = DsDimens.HSm).background(DsColors.Bg2, DsDimens.ShapeCtl).semantics { liveRegion = LiveRegionMode.Polite }.padding(horizontal = DsDimens.S2, vertical = DsDimens.S1),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon(if (voice.mode == ChatVoiceUi.Mode.Paused) "pause" else if (voice.note != null) "info" else "mic", size = DsDimens.IconRow, tint = DsColors.T3)
        Text(words, style = DsType.Desc, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
    }
}

/** Cru has the microphone: "Switch to this chat?" with Not now and Switch. */
@Composable
private fun SwitchPrompt(actions: ComposerActions) {
    Row(
        Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCtl).semantics { liveRegion = LiveRegionMode.Polite }.padding(start = DsDimens.S2, end = DsDimens.S1, top = DsDimens.S1, bottom = DsDimens.S1),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsIcon("mic", size = DsDimens.IconRow, tint = DsColors.T2)
        Text(ChatVoice.ASK_SWITCH, style = DsType.Desc.copy(color = DsColors.T1), modifier = Modifier.weight(1f))
        DsButton("Not now", { actions.voiceSwitch(false) }, variant = DsButtonVariant.Ghost, small = true)
        DsButton("Switch", { actions.voiceSwitch(true) }, small = true)
    }
}

// ─── Above the box ────────────────────────────────────────────────────────

/**
 * A message sent mid-turn (3.3.4, cc-queue): --bg2, radius 8. Queued:
 * "Sending · 2 lines · as one message, at the next tool call", the text,
 * "Tap to take it back". Handed over: "Sent · Claude is reading it" or
 * "Sent · waiting for Claude to pick it up".
 */
@Composable
private fun QueueRow(p: PendingInjection, onRecall: () -> Unit) {
    val queued = p.state == "queued"
    val lines = p.text.trim().lines().size
    Column(
        Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCtl)
            .clickable(enabled = queued, onClickLabel = "Take it back", role = Role.Button, onClick = onRecall)
            .padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S05),
    ) {
        Text(
            if (queued) "Sending · " + (if (lines == 1) "1 line" else "$lines lines") + " · as one message, at the next tool call"
            else "Sent · " + if (p.state == "started") "Claude is reading it" else "waiting for Claude to pick it up",
            style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis,
        )
        // Cut to four lines: say so, as the web does, since text silently cut off reads as text that was lost.
        var trimmed by remember(p.text) { mutableStateOf(false) }
        Text(p.text, style = DsType.Desc, maxLines = 4, overflow = TextOverflow.Ellipsis, onTextLayout = { if (it.hasVisualOverflow != trimmed) trimmed = it.hasVisualOverflow })
        Text(queueHint(p.state, trimmed), style = DsType.Meta)
    }
}

/**
 * A typed /autocompact the server holds for the turn's end (the web's held drawer, F73): the queue row's look,
 * handed over (it cannot be taken back: the server has it). "Held · until this turn ends", the command as typed,
 * "Auto-compact, from the end of this turn". It goes when the command's meta comes or the chat ends.
 */
@Composable
private fun HeldRow(text: String) {
    Column(
        Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCtl)
            .semantics(mergeDescendants = true) { stateDescription = HeldWords.TITLE }
            .padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S05),
    ) {
        Text(HeldWords.HEAD, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(text, style = DsType.Desc, maxLines = 4, overflow = TextOverflow.Ellipsis)
        Text(HeldWords.HINT, style = DsType.Meta)
    }
}

/** The held row's words, the web's (claude-chat.js renderHeld). */
object HeldWords {
    const val HEAD = "Held · until this turn ends"
    const val HINT = "Auto-compact, from the end of this turn"
    /** The web's title on the row. */
    const val TITLE = "Claude Code applies it when this turn ends"
}

/**
 * The queue row's last line, the web's .cc-queue-hint: "Tap to take it
 * back" while it can be, else "Claude already has it" or "Waiting for the
 * session to confirm"; "Shown trimmed · " first when its text was cut.
 */
fun queueHint(state: String, trimmed: Boolean): String =
    (if (trimmed) "Shown trimmed · " else "") + when (state) {
        "queued" -> "Tap to take it back"
        "started" -> "Claude already has it"
        else -> "Waiting for the session to confirm"
    }

/** An upload on its way (3.3.6): the name, a thin bar in --t2 and the percent in mono. */
@Composable
private fun UploadRow(u: UploadUi) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = DsDimens.HPill).semantics(mergeDescendants = true) { contentDescription = "Uploading ${u.name}, ${(u.fraction * 100).toInt()} percent" },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Text(u.name, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Box(Modifier.weight(2f).height(DsDimens.CtxBarH).background(DsColors.CtxTrack, DsDimens.ShapeCtxBar)) {
            Box(Modifier.fillMaxWidth(u.fraction.coerceIn(0f, 1f)).height(DsDimens.CtxBarH).background(DsColors.T2, DsDimens.ShapeCtxBar))
        }
        Text("${(u.fraction * 100).toInt()}%", style = DsType.Meta.merge(DsType.Figures), modifier = Modifier.widthIn(min = DsDimens.S8))
    }
}

/** The slash list (3.3.3): a menu above the box, "/name" and its description. */
@Composable
private fun SlashList(matches: List<SlashCommand>, onPick: (SlashCommand) -> Unit) {
    DsMenuPanel(Modifier.fillMaxWidth().heightIn(max = SlashListMaxH)) {
        for (c in matches) DsMenuItem("/" + c.name, { onPick(c) }, description = c.description.ifEmpty { c.argumentHint }.ifEmpty { null }, tick = false)
    }
}

private val SlashListMaxH = 240.dp

// ─── Its own sizes ───

/** The composer's widths (the web's container steps): from each, one more thing of its bar shows. */
private val SendKeysFrom = 588.dp
private val WordsFrom = 502.dp
private val ModelNameFrom = 367.dp
private val ModeWordFrom = 345.dp
private val ModelChevronFrom = 318.dp
