package mv.obitech.crundi.voice

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeycap
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.RobotHead
import mv.obitech.crundi.ui.shell.UsageGlance
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * Cru's screen (docs/build/redesign-5.md 3.4 to 3.8), in each of its three forms ([form]): floating and docked
 * on a tablet (the host draws the frame), and the whole screen on a phone, with the Back arrow top left in place
 * of close (and the system Back doing the same).
 *
 * Top to bottom: the header (mark, "Cru", the state as a dot and a word, the admin shield, the dock button on a
 * tablet, the "…" menu, close); the field with the two usage rings ([usage], or the shell's); the words heard
 * and Cru's reply, or the conversation (the chat view, and always when docked) with each turn's workings; the
 * hint; the bottom bar (attach, type, the mic, the chat view, stop listening), or the typing bar.
 *
 * [mic] and [voice] are the live levels; they are watched for crossing the quiet line, never polled, and drawn
 * only through the gate (rememberCruMotion): nothing is drawn while Cru is still.
 */
@Composable
fun VoiceScreen(
    ui: VoiceUi,
    mic: StateFlow<Float>,
    voice: StateFlow<Float>,
    onMic: () -> Unit,
    onClose: () -> Unit,
    onUnlock: (() -> Unit)? = null,
    onAllowMic: () -> Unit = {},
    shell: mv.obitech.crundi.ui.shell.ShellData? = null,
    /** Yes / No on a question awaiting the owner's answer. */
    onAnswer: (String) -> Unit = {},
    /** Asleep, listening on the phone for the wake word: says so. */
    waitingHint: String = "",
    /** The × by the owner's words: take back what he said, until the answer comes. */
    onCancel: () -> Unit = {},
    /** Compact, the chat view, keyboard mode and the rest of the screen's actions. */
    more: VoiceMore = VoiceMore(),
    form: CruForm = CruForm.Phone,
    /** The header's dock button (desktop forms): null, none. */
    onDock: (() -> Unit)? = null,
    /** Why docking is unavailable now ("Too narrow to dock"), or "". */
    dockWhy: String = "",
    /** The top bar's usage sample for the rings; null: the shell's. */
    usage: UsageGlance? = null,
    modifier: Modifier = Modifier,
) {
    val s = ui.state
    val phase = if (ui.blocked.isNotEmpty() || ui.needsMic) Phase.Ended else s.phase
    val tone = CruTone.of(ui, s.phase)
    val still = motionStill()
    val phone = form == CruForm.Phone
    val dock = form == CruForm.Dock
    val cells = remember(shell?.projects) { cellsOf(shell?.projects.orEmpty()) }
    val sample = usage ?: shell?.usage
    val rings = remember(sample) { CruRings.of(sample) }
    // The level that moves the field: his voice while listening, Cru's while it speaks; none otherwise.
    val quiet = remember { MutableStateFlow(0f) }
    val level = when (phase) { Phase.Listening -> mic; Phase.Speaking -> voice; else -> quiet }
    val motion = rememberCruMotion(phase, level, still)
    // Each typed send: the conversation goes to it, wherever it was scrolled.
    var sent by remember { mutableIntStateOf(0) }
    // What is typed to Cru (C1): the host's draft, kept across views and forms; never shown or saved in kid mode.
    val kidOn = ui.kid?.on == true
    // Kid mode is known once the server has said (a server without it: at once).
    val kidKnown = mv.obitech.crundi.api.KidApi.KID !in ui.caps || ui.kid != null
    var typed by rememberSaveable { mutableStateOf("") }
    var restored by rememberSaveable { mutableStateOf(false) }
    val setTyped = { t: String -> typed = t; if (!kidOn) more.onDraft(t) }
    val keyboardFor = more.onKeyboardFor ?: more.onKeyboard
    LaunchedEffect(kidKnown, kidOn) {
        if (!kidKnown) return@LaunchedEffect
        if (kidOn) {
            // The kid screen: the owner's draft is not shown (it stays saved), and the typing bar closes, for now.
            typed = ""; restored = false
            if (ui.keyboard) keyboardFor(false)
        } else if (!restored) {
            // A draft waiting: the typing bar comes back with it, without changing the owner's saved choice.
            restored = true
            val d = more.draft.orEmpty()
            if (typed.isEmpty() && d.isNotEmpty()) typed = d
            if (typed.isNotEmpty() && !ui.keyboard && ui.blocked.isEmpty()) keyboardFor(true)
        }
    }
    var usageOpen by remember { mutableStateOf(false) }
    val focus = LocalFocusManager.current
    // Phone and floating: the system Back leaves Cru as close does (in a bubble the host collapses it).
    // (The side-key overlay has no dispatcher: its session takes Back itself and hides.)
    if (androidx.activity.compose.LocalOnBackPressedDispatcherOwner.current != null) BackHandler(enabled = !dock) { onClose() }

    Box(
        modifier.fillMaxSize().background(if (dock) DsColors.Bg1 else DsColors.Bg0)
            // Esc (D16): floating and phone close; docked gives the keyboard back to the workbench.
            .onPreviewKeyEvent { e ->
                if (e.type == KeyEventType.KeyDown && e.key == Key.Escape) { if (dock) focus.clearFocus(force = true) else onClose(); true } else false
            },
    ) {
        Column(Modifier.fillMaxSize().then(if (phone) Modifier.safeDrawingPadding() else Modifier)) {
            val live = ui.screen?.takeIf { !kidOn && !it.kid }
            val full = live?.full == true
            // The chat view (owner, 18 Dec): no field; the state as a glow behind the header, and on the phone's forms
            // the usage as two bars in it. Docked and floating Cru sits beside the top bar's own meters: no bars (22 Dec).
            val chatHead = !full && (ui.chat || dock) && VoiceApi.HISTORY in ui.caps
            CruHeader(
                ui, tone, more, onClose, form, onDock, dockWhy, full,
                chatHead = chatHead, still = still, bars = rings.takeIf { chatHead && phone && sample != null },
                onUsage = if (more.services != null) ({ usageOpen = true }) else null,
            )
            androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
            // A short room (the keyboard up): the field gives way to the conversation.
            val room = maxHeight
            Column(Modifier.fillMaxSize().padding(horizontal = DsDimens.S4), horizontalAlignment = Alignment.CenterHorizontally) {
                // Kid mode runs on the PC: a note here, with the parent's controls.
                ui.kid?.takeIf { it.on }?.let { KidOnNote(it, more.live.onKid, more.live.onAsk) }
                val liveVolume = mv.obitech.crundi.api.volumeGain(ui.spend?.volume)
                val referer = if (ui.server.isNotEmpty()) "https://" + ui.server else ""
                val history = VoiceApi.HISTORY in ui.caps
                val chatView = (ui.chat || dock) && history
                val field: @Composable (Modifier) -> Unit = { m ->
                    CruField(
                        tone, motion, still, cells, rings,
                        m.semantics { contentDescription = tone.word + ". " + rings.label }
                            .clickable(enabled = more.services != null, role = Role.Button, onClickLabel = "Usage") { usageOpen = true },
                    )
                }
                val problem = ui.needsMic || ui.blocked.isNotEmpty()
                when {
                    live != null && full -> {
                        // Cru's own UI has the whole content area; the header's "Normal view" goes back.
                        LivePanel(live, liveVolume, ui.gameCommand, more.live, chat = false, modifier = Modifier.fillMaxWidth().weight(1f), referer = referer, full = true)
                        if (problem) Words(ui, phase, phone, motion, onAllowMic, onCancel, more, Modifier.padding(bottom = DsDimens.S1))
                        else FullCaption(ui)
                    }
                    chatView -> {
                        // Docked, Cru's screen is 300 high.
                        val fieldH = minOf(DOCK_FIELD, room * 0.4f)
                        // No field in the chat view (owner, 18 Dec): the conversation starts under the header (Cru's
                        // screen, when it shows something, keeps its place above it).
                        if (live != null) LivePanel(live, liveVolume, ui.gameCommand, more.live, chat = !dock, modifier = Modifier.fillMaxWidth().then(if (dock) Modifier.height(fieldH) else Modifier), referer = referer)
                        // No rule at its edges.
                        CruConversation(ui, more, Modifier.fillMaxWidth().weight(1f).padding(top = DsDimens.S1), phone, sent)
                        // Docked, the hint; in the phone's and floating chat view only the hold words while held
                        // (UAT F76, the web's .crv.chat .crv-hint.is-hold), just above the bottom bar.
                        if ((dock || ui.holding) && !ui.keyboard && !problem) Hint(ui, Modifier.padding(top = DsDimens.S2))
                        if (problem) Words(ui, phase, phone, motion, onAllowMic, onCancel, more, Modifier.padding(bottom = DsDimens.S1))
                        // Not a lost turn's: that stands by his words, with Resend.
                        else if (s.notice.isNotEmpty() && !lostNow(ui)) Text(s.notice, style = DsType.Meta.copy(color = DsColors.Warn), textAlign = TextAlign.Center, modifier = Modifier.padding(top = DsDimens.S15))
                    }
                    else -> {
                        if (live != null) LivePanel(live, liveVolume, ui.gameCommand, more.live, chat = false, modifier = Modifier.fillMaxWidth().weight(1.5f), referer = referer)
                        else field(Modifier.fillMaxWidth().weight(1.5f).heightIn(min = minOf(VOICE_FIELD_MIN, room * 0.4f)))
                        Words(ui, phase, phone, motion, onAllowMic, onCancel, more, Modifier.weight(1f, fill = true))
                        if (!ui.keyboard && !problem) Hint(ui, Modifier.padding(top = DsDimens.S4, bottom = DsDimens.S1))
                    }
                }
                // A question awaiting the owner's yes: by voice, typing or the buttons.
                if (s.question.isNotEmpty() && phase != Phase.Thinking) Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(top = DsDimens.S2)) {
                    Text(if (ui.keyboard) "Type yes or no" else "Say yes or no", style = DsType.Meta.copy(color = DsColors.T2))
                    Row(Modifier.padding(top = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                        DsButton("Yes", { onAnswer("yes") }, small = true)
                        DsButton("No", { onAnswer("no") }, small = true)
                    }
                }
                if (s.needsUnlock && onUnlock != null) DsButton("Unlock the phone", onUnlock, variant = DsButtonVariant.Primary, icon = "lock", modifier = Modifier.padding(top = DsDimens.S15))
                // Files waiting to go with the next turn (never in kid mode).
                if (ui.attachments.isNotEmpty() && !kidOn) AttachTray(ui.attachments, more.onRemoveAttachment)
            }
            }
            if (ui.keyboard) TypingBar(ui, phase, more, typed, setTyped, onMic, onCancel) { sent++ }
            else BottomBar(ui, tone, motion, still, onMic, onUnlock, more, dock)
        }
        // Phone: the Back arrow, top left, in place of close (owner, 18 Dec): no background, border or shadow.
        if (phone) Box(Modifier.safeDrawingPadding().padding(start = DsDimens.S25, top = DsDimens.S25)) {
            Box(
                Modifier.size(DsDimens.HField).clickable(role = Role.Button, onClickLabel = "Back", onClick = onClose).semantics { contentDescription = "Back" },
                contentAlignment = Alignment.Center,
            ) { DsIcon("arrow-left", size = DsDimens.IconLg, tint = DsColors.T1) }
        }
    }
    // The rings' tap: the top bar's meters sheet (the one usage view).
    val svc = more.services
    if (usageOpen && svc != null) CompositionLocalProvider(LocalAppServices provides svc) { mv.obitech.crundi.ui.operations.UsageSheetRoute { usageOpen = false } }
}

/** The heights: Cru's screen in the docked column, the voice view's field at least. */
private val DOCK_FIELD = 300.dp
private val VOICE_FIELD_MIN = 220.dp

/** What the voice screen's actions do; each defaults to nothing (a host that has not wired it). */
class VoiceMore(
    /** The Compact button (capability "voice-compact"). */
    val onCompact: () -> Unit = {},
    /** The chat view on (true) or off (capability "voice-history"). */
    val onChat: (Boolean) -> Unit = {},
    /** "Earlier messages" in the chat view. */
    val onMoreHistory: () -> Unit = {},
    /** Keyboard mode on (true) or back to voice: the owner's choice, kept for the next open. */
    val onKeyboard: (Boolean) -> Unit = {},
    /**
     * Keyboard mode on or off for now, the owner's choice left as it is (a draft brought back, kid mode; the web's
     * keyboard(on, false)); null: this host has no such switch, and [onKeyboard] is used.
     */
    val onKeyboardFor: ((Boolean) -> Unit)? = null,
    /** Words typed in keyboard mode, sent. */
    val onSend: (String) -> Unit = {},
    /** The owner is typing: activity, for the timeouts. */
    val onTyping: () -> Unit = {},
    /** The live screen's X and its page's messages, and kid mode's controls. */
    val live: LiveActions = LiveActions(),
    /** The attach button's choice (capability "voice-attach"); null: this host can't open pickers, no button. */
    val onAttach: ((AttachSource) -> Unit)? = null,
    /** The × on a chip in the tray. */
    val onRemoveAttachment: (String) -> Unit = {},
    /** An attached picture's small copy, by its id, for the chat view's chips. */
    val attachmentThumb: (suspend (String) -> androidx.compose.ui.graphics.ImageBitmap?)? = null,
    /** The speaker on one of Cru's replies: say it aloud. */
    val onSay: (String) -> Unit = {},
    /** The same speaker while that reply is being said: stop. */
    val onStopSaying: () -> Unit = {},
    /** The X on a faded bubble in the chat view: that phrase is not sent (true: the queued one; false: the words being heard). */
    val onDropLive: (Boolean) -> Unit = {},
    /** Resend, by his words that never reached the server (their message's key). */
    val onResend: (String) -> Unit = {},
    /** Float Cru as its own bubble; null: not offered here (inside the bubble, or bubbles unavailable). */
    val onBubble: (() -> Unit)? = null,
    /** The menu's "Cru's voice off" (true) or back on; null: not offered by this host. */
    val onVoiceOff: ((Boolean) -> Unit)? = null,
    /** The paired server's client, for what Cru shows in its replies (CruReplyMedia) and the usage sheet; null: only its cards. */
    val services: mv.obitech.crundi.ui.shell.AppServices? = null,
    /** The mic held past the hold time (O4): listen while held. */
    val onHoldStart: () -> Unit = {},
    /** Slid off the mic (true) or back: letting go there cancels. */
    val onHoldSlide: (Boolean) -> Unit = {},
    /** Let go: send what was heard, or cancel it (true). */
    val onHoldEnd: (Boolean) -> Unit = {},
    /** "Stop listening": the mic sleeps until Hey Cru or a tap. */
    val onSleep: () -> Unit = {},
    /** The text typed to Cru kept on this device (C1, D4); null: the host keeps none. */
    val draft: String? = null,
    /** The typed text changed (saved as the draft; "" when sent). */
    val onDraft: (String) -> Unit = {},
)

/** Where a file for Cru comes from. */
enum class AttachSource { Camera, Media, Files }

/** Under Cru's full UI: its latest words (a typed reply is read, not said) and any notice, a few lines at most. */
@Composable
private fun FullCaption(ui: VoiceUi) {
    val s = ui.state
    val line = s.notice.ifEmpty { s.reply }
    if (line.isEmpty()) return
    Text(
        line, style = DsType.Desc.copy(color = if (s.notice.isNotEmpty()) DsColors.Warn else DsColors.T2),
        textAlign = TextAlign.Center, maxLines = 3, overflow = TextOverflow.Ellipsis,
        modifier = Modifier.fillMaxWidth().padding(top = DsDimens.S15, start = DsDimens.S2, end = DsDimens.S2),
    )
}

/**
 * The header (3.5): 48 high, 12 16 0 16 (the phone's starts after the Back arrow, 56 in). The mark (20), "Cru"
 * 13/500, the state as a 6 dot in its colour and a word 12 --t2, "· server" when the app has more than one;
 * then the admin shield, Normal view (a full screen), the dock button (desktop forms), "…", close (not on the phone).
 */
@Composable
private fun CruHeader(
    ui: VoiceUi, tone: CruTone, more: VoiceMore, onClose: () -> Unit, form: CruForm, onDock: (() -> Unit)?, dockWhy: String, full: Boolean,
    chatHead: Boolean = false, still: Boolean = false, bars: CruRings.Model? = null, onUsage: (() -> Unit)? = null,
) {
    val phone = form == CruForm.Phone
    var askCompact by rememberSaveable { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth()) {
        Row(
            // Docked, the header is the tab rows' 40 band with no top padding, level with the workbench's tabs
            // beside it (the web's .shl-cru-dock .crv-head; UAT F44, F67).
            Modifier.fillMaxWidth().then(if (chatHead) Modifier.cruGlow(tone, still) else Modifier).height(if (form == CruForm.Dock) DsDimens.Tabs else HEADER_H)
                .padding(start = if (phone) BackRoom else DsDimens.S4, end = DsDimens.S2, top = if (form == CruForm.Dock) 0.dp else DsDimens.S3),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            RobotHead(Modifier.size(DsDimens.IconLg), size = DsDimens.IconLg)
            Text("Cru", style = DsType.Label, modifier = Modifier.padding(start = DsDimens.S2))
            Row(
                Modifier.padding(start = DsDimens.S25).weight(1f).semantics { contentDescription = "Cru: " + tone.word },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S15),
            ) {
                Box(Modifier.size(DsDimens.Dot).background(tone.dot, CircleShape))
                Text(tone.word, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1)
                if (ui.servers > 1 && ui.server.isNotEmpty() && !full) Text("· " + ui.server, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            }
            // The phone chat view's usage: after the state's spacer, just before the shield.
            if (bars != null) CruUsageBars(bars, onUsage)
            if (ui.spend?.adminMode == true) AdminShield()
            // Her voice off on this device: a sign, not a button (the switch stays in the menu); the kid screen always talks.
            if (ui.state.voiceOff && ui.kid?.on != true) Box(
                Modifier.size(DsDimens.HSm).semantics { contentDescription = "Cru's voice is off" }, contentAlignment = Alignment.Center,
            ) { DsIcon("volume-x", size = DsDimens.IconBtn, tint = DsColors.T3) }
            if (full) DsButton("Normal view", more.live.onNormal, small = true, icon = "minimize", modifier = Modifier.padding(end = DsDimens.S1))
            if (!phone && onDock != null) DsIconButton(
                if (form == CruForm.Dock) "float" else "dock",
                if (dockWhy.isNotEmpty()) dockWhy else if (form == CruForm.Dock) "Float" else "Dock as a side panel",
                onDock, enabled = dockWhy.isEmpty(),
            )
            CruMenu(ui, more, phone, full, form, onAsk = { askCompact = !askCompact })
            if (!phone) DsIconButton("x", "Close (Esc)", onClose)
        }
        // Compact asks first: a row under the header (a dialog can't open over the side-key overlay).
        if (askCompact) Column(
            Modifier.fillMaxWidth().padding(start = DsDimens.S4, end = DsDimens.S4, top = DsDimens.S2)
                .background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard).padding(DsDimens.S3),
            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            // The web's words, in full (one line, as .crv-confirm__t).
            Text("Compact Cru's conversation? It carries on from a summary; its notebook and memory search keep everything.", style = DsType.Desc.copy(color = DsColors.T1))
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsButton("Compact", { askCompact = false; more.onCompact() }, variant = DsButtonVariant.Primary, small = true)
                DsButton("Cancel", { askCompact = false }, variant = DsButtonVariant.Ghost, small = true)
            }
        }
    }
}

private val HEADER_H = 48.dp

/**
 * The menu's spending row (O5), as the web's spendLine: "Claude $1.20 of $20 · Deepgram $0.40 of $200". Claude's
 * part only with the API brain (no brain said counts as the API); Deepgram's limit $200 when none is set. What
 * was spent has two decimals ($12.50); a limit of none is ", no limit", else it is whole when it is ($20), else two decimals. The words are
 * Geist, the amounts Geist Mono with tabular figures (as spans).
 */
fun spendingRow(sp: mv.obitech.crundi.api.VoiceSettings?): androidx.compose.ui.text.AnnotatedString {
    if (sp == null) return androidx.compose.ui.text.AnnotatedString("")
    val mono = DsType.Figures.toSpanStyle()
    val money = { v: Double -> "$" + "%.2f".format(java.util.Locale.US, v) }
    return androidx.compose.ui.text.buildAnnotatedString {
        fun part(name: String, used: Double, limit: Double) {
            if (length > 0) append(" · ")
            append("$name ")
            withStyle(mono) { append(money(used)) }
            if (limit >= VoiceApi.NO_LIMIT_USD) { append(", no limit"); return }
            append(" of ")
            withStyle(mono) { append("$" + fmtUsd(limit)) }
        }
        if (sp.brain.ifEmpty { "api" } == "api") part("Claude", sp.spend.claudeUsd, sp.monthlyLimitUsd)
        part("Deepgram", sp.spend.deepgramUsd, sp.deepgramLimitUsd.takeIf { it > 0 } ?: 200.0)
    }
}

/**
 * The "…" menu (a sheet on the phone): the spending line; Chat view (ticked when on, "(new)" while Cru has
 * something unheard); Cru's voice off; Compact the conversation; Float as a bubble where the host can.
 */
@Composable
private fun CruMenu(ui: VoiceUi, more: VoiceMore, phone: Boolean, full: Boolean, form: CruForm, onAsk: () -> Unit) {
    var open by remember { mutableStateOf(false) }
    val unread by CruUnread.count.collectAsState()
    // Docked, the conversation always shows: no chat view to switch.
    val chatItem = VoiceApi.HISTORY in ui.caps && !full && form != CruForm.Dock
    val compactItem = VoiceApi.COMPACT in ui.caps
    val bubbleItem = more.onBubble != null && !full
    // Not on the kid screen, which always talks.
    val quietItem = more.onVoiceOff != null && ui.kid?.on != true
    val spend = spendingRow(ui.spend)
    val chatWords = if (unread > 0 && !ui.chat) "Chat view (new)" else "Chat view"
    Box {
        DsIconButton("more", "More", { open = true }, open = open)
        // Cru said something nobody heard: the sky dot until the chat view is opened.
        if (unread > 0 && !ui.chat && chatItem) Box(
            Modifier.align(Alignment.TopEnd).padding(top = DsDimens.IconTop, end = DsDimens.IconTop).size(DsDimens.Dot + DsDimens.S05 * 2)
                .background(DsColors.Bg0, CircleShape).padding(DsDimens.S05).background(DsColors.CruListen, CircleShape),
        )
        if (phone) {
            if (open) DsBottomSheet(onDismiss = { open = false }) { CruSheetRows(ui, more, full, form, unread, { open = false }, onAsk) }
        } else DsMenu(open, { open = false }, alignEnd = true) {
            if (spend.isNotEmpty()) {
                SpendRow(spend, Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2))
                DsMenuSeparator()
            }
            if (chatItem) DsMenuItem(chatWords, { open = false; more.onChat(!ui.chat) }, icon = "message-square", selected = ui.chat)
            if (quietItem) DsMenuItem("Cru's voice off", { more.onVoiceOff?.invoke(!ui.state.voiceOff) }, icon = "volume-x", checked = ui.state.voiceOff)
            if (compactItem) DsMenuItem("Compact the conversation", { open = false; onAsk() }, icon = "archive")
            if (bubbleItem) DsMenuItem("Float as a bubble", { open = false; more.onBubble?.invoke() }, icon = "message-circle")
        }
    }
}

/** The phone's "…" sheet, its rows (as the menu's): the spending row, Chat view, Cru's voice off, Compact, Float as a bubble. */
@Composable
internal fun CruSheetRows(ui: VoiceUi, more: VoiceMore, full: Boolean, form: CruForm, unread: Int, close: () -> Unit, onAsk: () -> Unit) {
    val chatItem = VoiceApi.HISTORY in ui.caps && !full && form != CruForm.Dock
    val spend = spendingRow(ui.spend)
    if (spend.isNotEmpty()) SpendRow(spend, Modifier.fillMaxWidth().padding(start = DsDimens.SheetRowPadH, end = DsDimens.SheetRowPadH, top = DsDimens.S1, bottom = DsDimens.S2))
    // Chat view is a choice ticked when on (the web's check), with the sky dot while Cru has said something unheard.
    val chatNew = unread > 0 && !ui.chat
    if (chatItem) DsSheetRow(
        "message-square", if (chatNew) "Chat view (new)" else "Chat view", { close(); more.onChat(!ui.chat) }, ticked = ui.chat, tickAtEnd = true,
        trailing = if (chatNew) ({ Box(Modifier.size(DsDimens.Dot).background(DsColors.CruListen, CircleShape)) }) else null,
    )
    if (more.onVoiceOff != null && ui.kid?.on != true) DsSheetRow("volume-x", "Cru's voice off", { more.onVoiceOff.invoke(!ui.state.voiceOff) }, checked = ui.state.voiceOff)
    if (VoiceApi.COMPACT in ui.caps) DsSheetRow("archive", "Compact the conversation", { close(); onAsk() })
    if (more.onBubble != null && !full) DsSheetRow("message-circle", "Float as a bubble", { close(); more.onBubble.invoke() })
}

/** The spending row: Geist 12 --t2, its amounts in mono (spendingRow's spans). */
@Composable
private fun SpendRow(text: androidx.compose.ui.text.AnnotatedString, modifier: Modifier) {
    Text(text, style = DsType.Meta.copy(color = DsColors.T2), modifier = modifier)
}

/** Admin mode is on (O10): the shield 14 in --bad; a tap says what it means (today's tip). */
@Composable
private fun AdminShield() {
    var tip by remember { mutableStateOf(false) }
    LaunchedEffect(tip) { if (tip) { kotlinx.coroutines.delay(3500); tip = false } }
    Box {
        Box(
            Modifier.size(DsDimens.HSm).clickable(role = Role.Button, onClickLabel = "What admin mode means") { tip = !tip }
                .semantics { contentDescription = "Admin mode is on: Cru can run any command" },
            contentAlignment = Alignment.Center,
        ) { DsIcon("shield", size = DsDimens.IconBtn, tint = DsColors.Bad) }
        // Under the shield, whatever the screen's density: the offset is the shield's height, in dp.
        val below = with(androidx.compose.ui.platform.LocalDensity.current) { (DsDimens.HSm + DsDimens.S1).roundToPx() }
        if (tip) androidx.compose.ui.window.Popup(alignment = Alignment.TopEnd, offset = androidx.compose.ui.unit.IntOffset(0, below), onDismissRequest = { tip = false }) {
            Text(
                "Admin mode is on: Cru can run any command on the server. Turn it off in Settings, or say \"admin mode off\".",
                style = DsType.Desc.copy(color = DsColors.T1),
                modifier = Modifier.widthIn(max = AttachMaxW).background(DsColors.Bg2, DsDimens.ShapeCard)
                    .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard).padding(DsDimens.S3),
            )
        }
    }
}

/**
 * The hint: "Say [Hey Cru], or hold the mic to talk", the wake word as a keycap (the web's words, F40). While the
 * mic is held it says what letting go does instead, --t2 (--bad once slid off), as the web's crv-hint__hold.
 */
@Composable
private fun Hint(ui: VoiceUi, modifier: Modifier = Modifier) {
    if (ui.holding) {
        Text(
            if (ui.holdCancel) HOLD_CANCEL else HOLD_HELD,
            style = DsType.Meta.copy(color = if (ui.holdCancel) DsColors.Bad else DsColors.T2), textAlign = TextAlign.Center,
            modifier = modifier,
        )
        return
    }
    Row(modifier.semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically) {
        Text("Say", style = DsType.Meta, modifier = Modifier.padding(end = DsDimens.S1))
        DsKeycap("Hey Cru")
        Text(", or hold the mic to talk", style = DsType.Meta)
    }
}

/**
 * Under the field (voice view): heard 13 --t3 with its cancel X, the queued line, Cru's reply 16 --t1 (17 on
 * the phone) centred, at most four lines before the chat view takes over (as the web's .crv-reply); its
 * written detail folded under a Details row (CruDetails), opened in place into its card; and a notice.
 * While Cru says a long reply, the part being said stays in view (SpeechFollow, inside the gate).
 */
@Composable
private fun Words(ui: VoiceUi, phase: Phase, phone: Boolean, motion: CruMotionState, onAllowMic: () -> Unit, onCancel: () -> Unit, more: VoiceMore, modifier: Modifier) {
    val s = ui.state
    val scroll = rememberScrollState()
    val box = remember { FloatArray(3) }   // the reply's top and height in the scrolled column, the visible height
    val own = remember { mutableStateOf(false) }
    LaunchedEffect(s.reply) { own.value = false }
    val rate = (ui.spend?.speechRate ?: 1.0).toFloat()
    // Following the reply down as it is said: a hook in the gate's frames while Speaking, gone when done.
    LaunchedEffect(phase == Phase.Speaking, s.reply) {
        if (phase != Phase.Speaking || s.reply.isEmpty()) { motion.follow = null; return@LaunchedEffect }
        val from = System.currentTimeMillis()
        val lasts = SpeechFollow.durationMs(s.reply, rate)
        motion.follow = follow@{ _ ->
            val elapsed = System.currentTimeMillis() - from
            if (own.value || elapsed > lasts) return@follow false
            val target = SpeechFollow.target(elapsed, lasts, box[0], box[1], box[2], scroll.maxValue.toFloat()) ?: return@follow false
            val cur = scroll.value.toFloat()
            if (kotlin.math.abs(target - cur) > 1f) scroll.dispatchRawDelta((target - cur) * 0.12f)
            true
        }
    }
    Column(
        modifier.fillMaxWidth().onSizeChanged { box[2] = it.height.toFloat() }
            .then(Modifier.ownScroll(own))
            // It ends above the bottom bar , as the web's .crv-words.
            .verticalScroll(scroll).padding(top = DsDimens.S3, bottom = DsDimens.S4),
        horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S3),
    ) {
        when {
            ui.needsMic -> Problem("mic", "Cru needs the microphone to hear you.") {
                DsButton("Allow the microphone", onAllowMic, variant = DsButtonVariant.Primary, icon = "mic")
            }
            ui.blocked.isNotEmpty() -> Problem("alert-triangle", ui.blocked)
            else -> {
                // What the owner said: live while listening, then what was asked; what he says while Cru thinks or speaks is queued under it.
                val heard = if (phase == Phase.Listening) s.heard else s.asked
                val queued = if (phase == Phase.Listening) "" else listOf(CruChat.queued(s), CruChat.hearing(s)).filter { it.isNotEmpty() }.joinToString(" ")
                if (heard.isNotEmpty()) Row(verticalAlignment = Alignment.CenterVertically) {
                    val parts = remember(heard) { CruAttach.parts(heard) }
                    val words = parts.filterIsInstance<SaidPart.Words>().joinToString("\n") { it.text }
                    Column(Modifier.weight(1f, fill = false), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S15)) {
                        val chips = parts.filterIsInstance<SaidPart.Chip>()
                        if (chips.isNotEmpty()) ChipRow(chips, null, Arrangement.Center)
                        // In quotes, as the web's .crv-ht (the kid screen's are bare).
                        if (words.isNotEmpty()) Text(if (ui.kid?.on == true) words else "“$words”", style = DsType.Control.copy(color = DsColors.T3), textAlign = TextAlign.Center, maxLines = 4)
                    }
                    // Until the answer comes, what he said can be taken back.
                    if (ui.blocked.isEmpty() && s.canCancel) DsIconButton("x", "Cancel what I said", onCancel, modifier = Modifier.padding(start = DsDimens.S1))
                }
                if (queued.isNotEmpty()) Text(
                    "Queued, answered next: “$queued”",
                    style = DsType.Meta.copy(color = DsColors.T2), textAlign = TextAlign.Center, maxLines = 3,
                    modifier = Modifier.semantics { contentDescription = "Queued, Cru answers it next: $queued" },
                )
                if (heard.isEmpty() && s.reply.isEmpty() && phase == Phase.Listening) {
                    Text(if (s.locked) "Ask anything. Changes wait for an unlock." else "Ask me anything, Sir.", style = DsType.Body.copy(color = DsColors.T3), textAlign = TextAlign.Center)
                }
                if (s.reply.isNotEmpty()) {
                    var over by remember(s.reply) { mutableStateOf(false) }
                    Text(
                        s.reply,
                        style = if (phone) SaidPhone else Said,
                        textAlign = TextAlign.Center, maxLines = 4, overflow = TextOverflow.Ellipsis,
                        onTextLayout = { over = it.hasVisualOverflow },
                        modifier = Modifier.onGloballyPositioned { box[0] = it.positionInParent().y; box[1] = it.size.height.toFloat() },
                    )
                    // Past four lines the chat view takes over.
                    if (over && VoiceApi.HISTORY in ui.caps) DsButton("Chat view", { more.onChat(true) }, variant = DsButtonVariant.Ghost, small = true, icon = "message-square")
                }
                // The written detail: folded under the spoken reply (Details and its size), opened in place; a new one starts folded.
                var detailOpen by remember(s.detail) { mutableStateOf(false) }
                CruDetails(s.reply, s.detail, detailOpen, { detailOpen = !detailOpen }, card = true)
                if (s.notice.isNotEmpty()) Text(s.notice, style = DsType.Meta.copy(color = DsColors.Warn), textAlign = TextAlign.Center)
                if (lostNow(ui) && phase != Phase.Thinking) DsButton("Resend", { more.onResend(ui.lost) }, small = true)
            }
        }
    }
}

/** The last turn never reached the server, and that is what the notice says. */
private fun lostNow(ui: VoiceUi): Boolean = ui.lost.isNotEmpty() && ui.state.notice == CruTurns.UNREACHABLE && ui.kid?.on != true

/** The owner touching the words scrolls them himself: following stops until the next reply. */
private fun Modifier.ownScroll(own: androidx.compose.runtime.MutableState<Boolean>): Modifier =
    this.pointerInput(Unit) {
        awaitEachGesture {
            awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            own.value = true
        }
    }

@Composable
private fun Problem(icon: String, text: String, action: @Composable () -> Unit = {}) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        DsIcon(icon, size = DsDimens.IconLg, tint = DsColors.Warn)
        Text(text, style = DsType.Body.copy(color = DsColors.T1), textAlign = TextAlign.Center)
        action()
    }
}

/**
 * The bottom bar (O3): 8 12 16. Left: Attach and Type to Cru (and Unlock while the phone is locked); the mic in
 * the middle; right: Chat view (on while it shows) and Stop listening.
 */
@Composable
private fun BottomBar(ui: VoiceUi, tone: CruTone, motion: CruMotionState, still: Boolean, onMic: () -> Unit, onUnlock: (() -> Unit)?, more: VoiceMore, dock: Boolean) {
    val canSwitch = ui.blocked.isEmpty()
    Row(Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S3, top = DsDimens.S2, bottom = DsDimens.S4), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            if (attachShown(ui, more)) AttachButton(more)
            if (canSwitch) DsIconButton("keyboard", "Type to Cru", { more.onKeyboard(true) })
            if (ui.state.locked && onUnlock != null) DsButton("Unlock", onUnlock, small = true, icon = "lock")
        }
        val phase = ui.state.phase
        // The web's words (crundi-voice.js render): asleep, the mic wakes Cru.
        val label = when { phase == Phase.Speaking -> "Stop talking"; phase == Phase.Ended -> "Wake Cru"; else -> "Talk" }
        CruMic(
            tone, motion, still, label, onMic,
            onHoldStart = more.onHoldStart, onHoldSlide = more.onHoldSlide, onHoldEnd = more.onHoldEnd,
            enabled = !(ui.needsMic || ui.blocked.isNotEmpty()) || phase == Phase.Ended, holding = ui.holding,
        )
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1, Alignment.End)) {
            if (VoiceApi.HISTORY in ui.caps && !dock) DsIconButton("message-square", if (ui.chat) "Back to the voice view" else "Chat view", { more.onChat(!ui.chat) }, on = ui.chat)
            // Always in its place (nothing reflows): asleep, unavailable, saying how to wake the mic instead.
            val asleep = phase == Phase.Ended || ui.blocked.isNotEmpty()
            DsIconButton("mic-off", if (asleep) "The mic is asleep: tap the mic or say Hey Cru" else "Stop listening", more.onSleep, enabled = !asleep)
        }
    }
}

/** The hold words (the web's HOLD_WORDS), said in the hint line while the mic is held. */
internal const val HOLD_HELD = "Listening while held: let go to send, slide away to cancel"
internal const val HOLD_CANCEL = "Let go to cancel"

/**
 * Keyboard mode's bar: back to voice (mic), Attach, the field "Type to Cru" (1 to 4 lines; the keyboard's Send
 * sends), Send (Stop while Cru says a typed turn's answer, or cancels a typed turn being answered).
 */
@Composable
private fun TypingBar(ui: VoiceUi, phase: Phase, more: VoiceMore, typed: String, setTyped: (String) -> Unit, onMic: () -> Unit, onCancel: () -> Unit, onSent: () -> Unit) {
    val canSwitch = ui.blocked.isEmpty()
    // Send works with files alone, as with words.
    val filesReady = ui.attachments.any { it.ready }
    val send = { val t = typed.trim(); if (t.isNotEmpty() || filesReady) { more.onSend(t); setTyped(""); onSent() } }
    Row(
        Modifier.fillMaxWidth().padding(start = DsDimens.S3, end = DsDimens.S3, top = DsDimens.S2, bottom = DsDimens.S4),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
    ) {
        if (canSwitch) DsIconButton("mic", "Back to voice", { more.onKeyboard(false) })
        if (attachShown(ui, more)) AttachButton(more)
        val empty = typed.isBlank() && !filesReady
        // Send at the field's right end (the web's .crv-typebox): Stop while Cru says a typed turn's answer, or
        // to cancel a typed turn being answered.
        CruTypeField(typed, { setTyped(it); more.onTyping() }, send, Modifier.weight(1f)) {
            when {
                phase == Phase.Speaking && empty -> DsIconButton("stop", "Stop talking", onMic)
                phase == Phase.Thinking && empty && ui.state.canCancel -> DsIconButton("stop", "Stop", onCancel)
                else -> DsIconButton("send", "Send", { send() }, enabled = !empty)
            }
        }
    }
}

/**
 * The typing field (ds-field): --bg2, a --line-2 hairline, radius 8, 13 text, 1 to 4 lines, padded 5 6 5 12 with
 * [trailing] (Send, 28) inside its right end, at its foot; the keyboard's action sends too.
 */
@Composable
private fun CruTypeField(value: String, onChange: (String) -> Unit, onSend: () -> Unit, modifier: Modifier, trailing: @Composable () -> Unit) {
    BasicTextField(
        value, onChange,
        modifier.heightIn(min = DsDimens.HCtl).semantics { contentDescription = "Type to Cru" },
        textStyle = DsType.Control,
        cursorBrush = SolidColor(DsColors.T1),
        maxLines = 4,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send, capitalization = KeyboardCapitalization.Sentences),
        keyboardActions = KeyboardActions(onSend = { onSend() }),
        decorationBox = { inner ->
            Row(
                Modifier.fillMaxWidth().heightIn(min = DsDimens.HField).background(DsColors.Bg2, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl)
                    .padding(start = DsDimens.S3, end = DsDimens.S15, top = TypePadV, bottom = TypePadV),
                verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
            ) {
                Box(Modifier.weight(1f).heightIn(min = DsDimens.HSm), contentAlignment = Alignment.CenterStart) {
                    if (value.isEmpty()) Text("Type to Cru", style = DsType.Control.copy(color = DsColors.T3))
                    inner()
                }
                trailing()
            }
        },
    )
}

/** The attach button shows: a host that can open pickers, a server that takes files, not kid mode, nothing blocking. */
private fun attachShown(ui: VoiceUi, more: VoiceMore) =
    more.onAttach != null && VoiceApi.ATTACH in ui.caps && ui.kid?.on != true && ui.blocked.isEmpty() && !ui.needsMic

/** The paperclip: Camera, Photos and videos, or Files. */
@Composable
private fun AttachButton(more: VoiceMore) {
    var open by remember { mutableStateOf(false) }
    Box {
        DsIconButton("paperclip", "Attach", { open = true }, open = open)
        DsMenu(open, { open = false }) {
            for ((src, icon, label) in listOf(
                Triple(AttachSource.Camera, "camera", "Camera"),
                Triple(AttachSource.Media, "image", "Photos and videos"),
                Triple(AttachSource.Files, "file", "Files"),
            )) DsMenuItem(label, { open = false; more.onAttach?.invoke(src) }, icon = icon)
        }
    }
}

/**
 * Files and shared text waiting to go with the next turn: a chip each, the picture's thumbnail, faded while
 * uploading, --bad with why if it failed, X to take it out.
 */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun AttachTray(list: List<CruAtt>, onRemove: (String) -> Unit) {
    androidx.compose.foundation.layout.FlowRow(
        Modifier.fillMaxWidth().padding(top = DsDimens.S2),
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S15, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S15),
    ) {
        for (a in list) {
            Row(
                Modifier.widthIn(max = AttachMaxW).alpha(if (a.up) 0.6f else 1f).background(DsColors.Bg2, DsDimens.ShapeCtl)
                    .border(DsDimens.Hairline, if (a.bad.isNotEmpty()) DsColors.Bad else DsColors.Line2, DsDimens.ShapeCtl)
                    .padding(start = DsDimens.S15, top = DsDimens.S1, bottom = DsDimens.S1)
                    .semantics { contentDescription = if (a.bad.isNotEmpty()) a.name + ": " + a.bad else if (a.up) a.name + ", uploading" else a.name },
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S15),
            ) {
                val t = a.thumb
                if (t != null) androidx.compose.foundation.Image(t.asImageBitmap(), null, Modifier.size(DsDimens.IconXl).background(DsColors.Bg3, DsDimens.ShapeKbd), contentScale = androidx.compose.ui.layout.ContentScale.Crop)
                else DsIcon(if (a.ref.isNotEmpty() && a.id.isEmpty()) "link" else "file", size = DsDimens.IconRow, tint = DsColors.T2)
                Text(
                    if (a.bad.isNotEmpty()) a.name + ": " + a.bad else if (a.up) a.name + " · uploading" else a.name,
                    style = DsType.Meta.copy(color = if (a.bad.isNotEmpty()) DsColors.Bad else DsColors.T1),
                    maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false),
                )
                DsIconButton("x", "Remove " + a.name, { onRemove(a.key) }, row = true)
            }
        }
    }
}

/** Following Cru's reply down as it is said (crundi-voice.js followSpeech), with no Compose in it (SpeechFollowTest). */
object SpeechFollow {
    /** How long [text] takes to say: 14 characters a second at normal speed, at least 1.5 s. */
    fun durationMs(text: String, rate: Float): Long = maxOf(1500L, (text.length / (14f * rate.coerceAtLeast(0.1f)) * 1000f).toLong())

    /**
     * Where to scroll to, [elapsed] ms into saying a reply lasting [lasts]:
     * the point that far through it ([top], [height] in the scrolled column)
     * a third of the way down the visible [view]. Null when it all fits.
     */
    fun target(elapsed: Long, lasts: Long, top: Float, height: Float, view: Float, max: Float): Float? {
        if (max < 4f || height <= 0f) return null
        val frac = (elapsed.toFloat() / lasts.coerceAtLeast(1L)).coerceIn(0f, 1f)
        return (top + frac * height - view / 3f).coerceIn(0f, max)
    }
}

// ─── Its own sizes ───

/** Back stands at the header's start on a phone. */
private val BackRoom = 56.dp
private val AttachMaxW = 240.dp
/** What Cru says, in the voice view. */
private val SaidPhone = DsType.Body.copy(fontSize = 17.sp, lineHeight = 25.sp)
private val Said = DsType.Body.copy(fontSize = 16.sp, lineHeight = 23.sp)
/** The text field's room over and under its words (the web's .crv-typebox). */
private val TypePadV = 5.dp
