package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.ui.unit.Dp
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.text.style.TextAlign
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import mv.obitech.crundi.ui.theme.DsChatLog
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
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
import java.io.IOException
import java.io.OutputStream
import java.net.URI
import java.net.URLDecoder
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
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.PendingInjection
import mv.obitech.crundi.api.rememberServerImage
import mv.obitech.crundi.api.ErrorWords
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
import mv.obitech.crundi.ui.panels.WidgetToolExtra
import mv.obitech.crundi.ui.panels.WithPanelDock
import mv.obitech.crundi.ui.panels.widgetToolExtra
import mv.obitech.crundi.ui.planning.FactoryRoutes
import mv.obitech.crundi.ui.shell.ChatOnScreenEffect
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.DropKind
import mv.obitech.crundi.ui.workbench.LocalPane
import mv.obitech.crundi.ui.workbench.PaneDrop
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.ParkedBody
import mv.obitech.crundi.ui.workbench.paneDropTarget
import mv.obitech.crundi.ui.workspace.files.FileViewDialog
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.runtime.compositionLocalOf

/**
 * Asks the chat's log to bring one entry into view (build spec 3, 3.2.6:
 * the wait line's press). The entry's card then has a 600 ms flash of its
 * border ([LocalChatFlash]), once.
 */
class ChatLogControl {
    internal val asks = MutableSharedFlow<String>(extraBufferCapacity = 4)
    /** Scroll the log to the entry [id] and flash it once. */
    fun goTo(id: String) { asks.tryEmit(id) }
}

/** The entry whose card flashes its border just now (one 600 ms change), else null. */
val LocalChatFlash = compositionLocalOf<String?> { null }

/** How long the flash of a card that was gone to lasts. */
internal const val CHAT_FLASH_MS = 600L

/** The index of the row that holds the entry [id], or -1. */
internal fun chatRowIndex(rows: List<ChatRow>, id: String): Int = rows.indexOfFirst { r ->
    when (r) {
        is ChatRow.One -> r.entry.id == id
        is ChatRow.Batch -> r.entries.any { it.id == id }
    }
}

/**
 * The conversation itself (build spec 3, 3.1): the log of messages, tools
 * and cards, the activity row, the ended notice, and Go to the newest (the
 * suggested reply lies over the log's bottom, in Chat.kt). [listModifier] goes
 * on the list (the pull up's scroll connection); [footer] adds rows after the
 * last one; [bottomRoom] is the height of what lies over the log's bottom.
 */
@Composable
internal fun ColumnScope.ChatLog(
    ui: ChatUi, actions: ChatActions, control: ChatLogControl,
    listModifier: Modifier = Modifier, footer: LazyListScope.() -> Unit = {}, bottomRoom: Dp = 0.dp,
) {
    val c = ui.chat
    val entries = chatLogEntries(c)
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
    // Room growing at the end (the suggestion's band coming, issue 11) moves a log that was AT its end up by as much,
    // so its last message stays clear of the band (the web's stickBottom); a reader scrolled up, even a little, stays.
    // Decided from the list's own layout once it carries the new room at its end.
    val roomPx = with(LocalDensity.current) { bottomRoom.roundToPx() }
    val padPx = with(LocalDensity.current) { (DsChatLog.PadBottom + bottomRoom).roundToPx() }
    val slackPx = with(LocalDensity.current) { DsChatLog.EndSlack.roundToPx() }
    var roomWas by remember { mutableIntStateOf(roomPx) }
    LaunchedEffect(roomPx) {
        val grew = roomPx - roomWas
        roomWas = roomPx
        if (grew <= 0) return@LaunchedEffect
        val info = withTimeoutOrNull(ROOM_WAIT_MS) { snapshotFlow { list.layoutInfo }.first { it.afterContentPadding == padPx } } ?: return@LaunchedEffect
        if (ChatJump.wasAtEndBefore(info, grew, slackPx)) list.scrollBy(grew.toFloat())
    }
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
    LaunchedEffect(entries.size) { if (jumpShown) newBelow = true }
    LaunchedEffect(list) { snapshotFlow { ChatJump.atEnd(list.layoutInfo, density) }.collect { if (it) newBelow = false } }
    val jumpScope = rememberCoroutineScope()
    // New rows and a growing last one (a reply streaming in) keep the end in view, while following.
    LaunchedEffect(entries.size, lastLen, act, c.exited) {
        if (follow.shouldFollow) toEnd(animate = false)
    }
    val rows = remember(entries, c.agents) { foldToolBatches(entries, c.agents) }
    val rowsNow = rememberUpdatedState(rows)
    // The wait line's press (3.2.6): the entry comes into view and its card flashes once.
    var flash by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(control, list) {
        control.asks.collect { id ->
            val i = chatRowIndex(rowsNow.value, id)
            if (i < 0) return@collect
            // Gone up the log on purpose: it stops following the end until the reader is back there.
            follow.released(atEnd = false)
            list.animateScrollToItem(i)
            flash = id
            delay(CHAT_FLASH_MS)
            flash = null
        }
    }
    Box(Modifier.weight(1f).fillMaxWidth()) {
      // Widgets Claude docked to this chat sit above the conversation, at most 42% of it (ui.panels).
      DockedPanels(ui.panelDock, c.id) {
      Box(Modifier.fillMaxSize()) {
        // Day markers (D17): the words of each row's day, "now" read once as the log is drawn (no clock runs for them).
        val now = remember(rows) { System.currentTimeMillis() }
        val days = remember(rows, now) { chatDayMarks(rows, now) }
        val latestTodo = remember(entries) { entries.lastOrNull { it.kind == "tool" && it.name == "TodoWrite" }?.id }
        // A long message folded again from its end (ChatFold.kt): its bubble stays in view, its top at the log's top
        // when it was above it, never somewhere else in the log.
        val foldKeep = remember(list) {
            { id: String ->
                jumpScope.launch {
                    androidx.compose.runtime.withFrameNanos { }
                    val i = chatRowIndex(rowsNow.value, id)
                    if (i < 0) return@launch
                    val info = list.layoutInfo.visibleItemsInfo.firstOrNull { it.index == i }
                    if (i < list.firstVisibleItemIndex || (info != null && info.offset < list.layoutInfo.viewportStartOffset)) list.scrollToItem(i)
                }
                Unit
            }
        }
        CompositionLocalProvider(LocalChatFlash provides flash, LocalLatestTodo provides latestTodo, LocalChatFoldKeep provides foldKeep) {
        LazyColumn(
            Modifier.fillMaxSize().then(listModifier), state = list,
            // [bottomRoom]: what lies over the log's bottom (the suggestion's band, issue 11), so the last message scrolls clear of it.
            contentPadding = PaddingValues(start = DsChatLog.Pad, end = DsChatLog.Pad, top = DsChatLog.Pad, bottom = DsChatLog.PadBottom + bottomRoom),
        ) {
            // A batch of tool calls Claude Code has labelled folds into one row (ChatSummaries.kt).
            // Entries are 12 apart; a tool row right after another joins its run (one rule down them).
            itemsIndexed(rows, key = { _, r -> r.key }) { i, r ->
                val day = days[i]
                val gap = if (i == 0) 0.dp else if (day == null && runJoins(rows.getOrNull(i - 1), r, c.id)) 0.dp else DsChatLog.Gap
                LogItem(Modifier.padding(top = gap)) {
                    if (day != null) DayMark(day)
                    when (r) {
                        is ChatRow.One -> {
                            ChatEntryView(r.entry, c.id, ui.open, actions, c.agents, ui.busyEntries, ui.factoryDiffs)
                            // A widget Claude opened inline, or its check's pictures, where the call is (build spec 6, 3.6).
                            WidgetToolExtra(r.entry, c.project, c.id)
                        }
                        is ChatRow.Batch -> {
                            ToolBatchRow(r, c.id, ui.open, actions, c.agents, ui.busyEntries)
                            // A folded batch still shows the widget it opened inline, under its row.
                            for (e in r.entries) if (widgetToolExtra(e)?.first == "inline") WidgetToolExtra(e, c.project, c.id)
                        }
                    }
                }
            }
            if (act != null) item(key = "~activity") { LogItem(Modifier.padding(top = DsChatLog.Gap)) { ActivityRow(act) } }
            if (c.exited) item(key = "~ended") { LogItem(Modifier.padding(top = DsChatLog.Gap)) { NoticeRow(endedWords(c.exitCode)) } }
            footer()
        }
        }
        JumpToNewest(jumpShown, newBelow, {
            newBelow = false
            follow.jumped()
            jumpScope.launch { toEnd(animate = true) }
        // At the log's bottom right, 12 in (3.1).
        }, Modifier.align(Alignment.BottomEnd).padding(end = DsChatLog.JumpInset, bottom = DsChatLog.JumpInset + bottomRoom))
      }
      }
    }
    }

/** The activity row's words while a /compact runs (the web's syncActivity). */
internal const val COMPACTING = "Compacting the conversation\u2026 this can take a while on a long session"

/**
 * The in-log activity row's words while the chat works and nothing streams:
 * "Compacting the conversation…" while your last message, with no reply or
 * tool after it yet, is a /compact; "Thinking" right after a message;
 * "Working…" otherwise. None while a reply or a tool shows its own progress.
 */
internal fun activity(c: ChatState): String? {
    if (c.state != AgentState.Working) return null
    val shown = c.visible
    val last = shown.lastOrNull() ?: return "Working\u2026"
    if (last.streaming || (last.kind == "tool" && last.status == "running")) return null
    for (e in shown.asReversed()) {
        if (e.kind == "user") { if (e.text.trim().startsWith("/compact")) return COMPACTING; break }
        if (e.kind == "assistant-text" || e.kind == "tool") break
    }
    return if (last.kind == "user") "Thinking" else "Working\u2026"
}

/** The server's notice while Claude starts (3.1); it patches it away once Claude is up. */
internal const val STARTING_CLAUDE = "Starting Claude\u2026"

/**
 * The entries the log draws: every visible one, but not "Starting Claude…" once the chat has ended
 * (a Claude that ended before its first turn leaves it standing above the ended notice; F27).
 */
internal fun chatLogEntries(c: mv.obitech.crundi.api.model.ChatState): List<mv.obitech.crundi.api.model.ChatEntry> {
    val v = c.visible
    return if (c.exited && v.any { it.kind == "notice" && it.text == STARTING_CLAUDE }) v.filterNot { it.kind == "notice" && it.text == STARTING_CLAUDE } else v
}

/** The notice under the log of a chat whose Claude has ended (3.1, Android's words on every client). */
internal fun endedWords(code: Int?): String =
    "This chat's Claude has ended" + (code?.takeIf { it != 0 }?.let { " (code $it)" } ?: "") + ". Put it away and resume it from the workbench, or start a new chat."

/** Each row's day marker (D17), or null: before the first entry of each local day; none for an entry with no time (an older server). */
internal fun chatDayMarks(rows: List<ChatRow>, now: Long, zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): List<String?> {
    var before = 0L
    return rows.map { r ->
        val at = when (r) { is ChatRow.One -> r.entry.at; is ChatRow.Batch -> r.entries.first().at }
        val mark = if (ChatDays.startsDay(at, before, zone)) ChatDays.label(at, now, zone).ifEmpty { null } else null
        if (at > 0) before = at
        mark
    }
}

/** A row of the run of tools: a tool entry (an agent row too) or a batch. */
private fun runRow(r: ChatRow?): Boolean = when (r) {
    is ChatRow.Batch -> true
    is ChatRow.One -> r.entry.kind == "tool"
    null -> false
}

/** [r] joins the run [before] it: both tool rows, and nothing Claude showed hangs under the first. */
private fun runJoins(before: ChatRow?, r: ChatRow, chatId: String): Boolean {
    if (!runRow(before) || !runRow(r)) return false
    val shows = when (before) {
        is ChatRow.One -> before.entry.status == "done" && before.entry.media(chatId).isNotEmpty()
        is ChatRow.Batch -> before.entries.any { it.status == "done" && it.media(chatId).isNotEmpty() }
        null -> false
    }
    return !shows
}

/** One row of the log: full width, and in a wide chat (full screen) centred in 820. */
@Composable
private fun LogItem(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
        Column(modifier.widthIn(max = DsChatLog.MaxW).fillMaxWidth()) { content() }
    }
}

/** A day marker (D17): mono 11 / 500 --t3, centred, 12 below (the row's gap is above it). */
@Composable
internal fun DayMark(label: String) {
    Text(
        label, style = DsChatLog.Day, textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().padding(bottom = DsChatLog.Gap).semantics { heading() },
    )
}

/**
 * The goal bar (/goal, 3.1) for above the composer: a --bg2 card, radius 8:
 * "Goal" 12 --t3 (the spinner before it while it loops), the condition 13
 * --t1, "check 3" mono, Clear (ghost small). Once the loop has stopped with
 * checks made: "The goal loop has stopped. Send /goal to ask for its current
 * verdict." Nothing without a goal. [onClear] sends "/goal clear".
 */
@Composable
fun ChatGoalBar(goal: JsonObject?, onClear: () -> Unit, modifier: Modifier = Modifier) {
    val g = goal ?: return
    val condition = (g["condition"] as? JsonPrimitive)?.contentOrNull.orEmpty()
    val looping = (g["looping"] as? JsonPrimitive)?.booleanOrNull == true
    val checks = (g["verdicts"] as? JsonPrimitive)?.intOrNull ?: 0
    Column(
        modifier.fillMaxWidth().clip(DsDimens.ShapeCtl).background(DsColors.Bg2)
            .padding(start = DsChatLog.BoxPadH, end = DsDimens.S1, top = DsDimens.S1, bottom = DsDimens.S1),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (looping) RowSpinner()
            Text("Goal", style = DsType.Meta)
            Text(condition, style = DsType.Control, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(goalChecks(checks, looping), style = DsChatLog.Result, maxLines = 1)
            DsButton("Clear", onClear, variant = DsButtonVariant.Ghost, small = true)
        }
        if (!looping && checks > 0) Text(
            "The goal loop has stopped. Send /goal to ask for its current verdict.",
            style = DsType.Meta, modifier = Modifier.padding(bottom = DsDimens.S1, end = DsDimens.S2),
        )
    }
}

/** The goal bar's figure: "check 3" once checked; else "running" while it loops, or "set". */
internal fun goalChecks(checks: Int, looping: Boolean): String = when {
    checks > 0 -> "check $checks"
    looping -> "running"
    else -> "set"
}

/** The chat's docked widgets (ui.panels.WithPanelDock) when [on]; just the content otherwise (screenshots of the chat alone). */
@Composable
internal fun DockedPanels(on: Boolean, chatId: String, content: @Composable () -> Unit) {
    if (on) WithPanelDock(chatId) { content() } else content()
}

/**
 * The suggested next message (3.1; the web's cc-sug): "Suggested, tap to
 * send" 12 --t3 over a chip (--bg2, a --line hairline, radius 8, --bg3 while
 * pressed, padding 8 32 8 12, the text --t1 in the chat's own size), right,
 * above the composer, at most the band's width; a tap sends it, the x at its
 * top right drops it. Only the chip has a fill; the band
 * under it is the chat's own ground (owner, issues 4b and 11).
 */
@Composable
internal fun SuggestionBubble(text: String, onSend: () -> Unit, onDismiss: () -> Unit, modifier: Modifier = Modifier) {
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    // The web's .cc-sug-row: the caption 2 over the chip, both at the right.
    Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
        Text("Suggested, tap to send", style = DsType.Meta, modifier = Modifier.padding(end = DsDimens.S1))
        // The web's .cc-sug: padding 8 32 8 12, the text in the chat's own size (follows Aa; 15 on the phone),
        // the x at the top right, 4 in from the edge (5 from the outside, over the hairline).
        Box(
            modifier.clip(DsChatLog.SugShape)
                .background(if (pressed) DsColors.Bg3 else DsColors.Bg2, DsChatLog.SugShape)
                .border(DsDimens.Hairline, DsColors.Line, DsChatLog.SugShape)
                .clickable(interactionSource = press, indication = null, onClickLabel = "Send it", onClick = onSend),
        ) {
            Text(
                text, style = chatBody().copy(color = DsColors.T1),
                modifier = Modifier.padding(start = DsDimens.S3, top = DsDimens.S2, bottom = DsDimens.S2, end = DsChatLog.SugPadEnd),
            )
            DsIconButton("x", "Dismiss the suggestion", onDismiss, Modifier.align(Alignment.TopEnd).padding(top = DsDimens.S1, end = DsDimens.S1), row = true)
        }
    }
}

/** How long the log waits to be laid out with new room at its end before it gives up moving (a frame or two). */
private const val ROOM_WAIT_MS = 500L
