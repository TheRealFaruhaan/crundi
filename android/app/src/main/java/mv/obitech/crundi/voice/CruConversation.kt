package mv.obitech.crundi.voice

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.SnapshotStateMap
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.flow.first
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.ui.chats.ChatDays
import mv.obitech.crundi.ui.chats.toEnd
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * Cru's conversation (docs/build/redesign-5.md 3.8): the chat view's messages, and the docked column's. Day
 * markers; the owner's bubbles right on --bg3 with attachment chips; Cru's replies left as text (said part,
 * then the shown part as Markdown) with a speaker button; say-now lines as their own messages; reply media
 * under the reply; a typing bubble while Cru thinks; faded "queued" and "hearing" bubbles with their X. Each
 * turn's workings fold into one row under the owner's words (capability "cru-workings").
 */
@Composable
internal fun CruConversation(ui: VoiceUi, more: VoiceMore, modifier: Modifier, phone: Boolean, sent: Int = 0) {
    val list = ui.history
    val hearing = CruChat.hearing(ui.state)
    // Said or typed while Cru answers: shown as queued, asked as soon as the answer comes.
    val queued = CruChat.queued(ui.state)
    val thinking = CruChat.thinking(ui.state)
    val speakingAt = CruChat.speakingIndex(list, ui.state)
    val state = rememberLazyListState()
    // New messages: followed down unless the owner has scrolled up to read; as a Claude chat's (ui.chats.ChatFollow).
    val density = androidx.compose.ui.platform.LocalDensity.current.density
    val follow = mv.obitech.crundi.ui.chats.rememberChatFollow(state, density)
    mv.obitech.crundi.ui.chats.KeepBottomInView(state, follow) { follow.toEnd(state, animate = false) }
    val first = remember { booleanArrayOf(true) }
    val last = list.lastOrNull()
    LaunchedEffect(last?.key, last?.speak?.length, last?.show?.length, last?.media?.size, last?.workings?.size, hearing, queued, thinking, ui.historyLoaded) {
        if (first[0] || follow.shouldFollow) {
            androidx.compose.runtime.snapshotFlow { state.layoutInfo.totalItemsCount }.first { it > 0 }
            follow.toEnd(state, animate = false)
        }
        if (list.isNotEmpty()) first[0] = false
    }
    LaunchedEffect(sent) {
        if (sent == 0) return@LaunchedEffect
        follow.jumped()
        follow.toEnd(state, animate = true)
    }
    val keys = remember(list) { val seen = HashSet<String>(); list.map { m -> var k = m.key; while (!seen.add(k)) k += "'"; k } }
    // Opened rows, for this session only: every turn starts closed, nothing is kept.
    val opened = remember { mutableStateMapOf<String, Boolean>() }
    val now = remember(list.size) { System.currentTimeMillis() }
    val workings = VoiceApi.WORKINGS in ui.caps
    val replyStyle = DsType.Body.copy(fontSize = if (phone) 15.sp else 16.sp, lineHeight = if (phone) 24.sp else 24.sp, color = DsColors.T1)
    // Fades out at its edges (12 at the field, 16 at the bar), as the web's .crv-chat: what scrolls away never reads as a bar.
    LazyColumn(modifier, state = state, contentPadding = androidx.compose.foundation.layout.PaddingValues(top = DsDimens.S3, bottom = DsDimens.S4), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        if (ui.moreHistory) item(key = "more") {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { DsButton("Earlier messages", more.onMoreHistory, variant = DsButtonVariant.Ghost, small = true, icon = "chevron-up") }
        }
        if (list.isEmpty() && hearing.isEmpty() && !thinking) item(key = "none") {
            Text(
                when {
                    ui.historyError.isNotEmpty() -> ui.historyError
                    !ui.historyLoaded -> "Loading the conversation…"
                    else -> "No messages yet."
                },
                style = DsType.Meta.copy(color = if (ui.historyError.isNotEmpty()) DsColors.Warn else DsColors.T3),
                textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = DsDimens.S6),
            )
        }
        items(list.size, key = { keys[it] }) { i ->
            val m = list[i]
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                val before = list.getOrNull(i - 1)?.at ?: 0L
                if (ChatDays.startsDay(m.at, before)) DayMarker(ChatDays.label(m.at, now))
                if (m.said.isNotEmpty()) OwnerBubble(m.said, m.at, more.attachmentThumb)
                if (m.lost && ui.kid?.on != true) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Text(CruTurns.UNREACHABLE, style = DsType.Meta.copy(color = DsColors.Warn))
                    DsButton("Resend", { more.onResend(m.key) }, small = true, enabled = !thinking)
                }
                // Runs only while Cru still thinks about this very turn: once it is over, the chevron and the final count.
                // Drawn from the first step on (as the web), so a turn that calls no tool shows no row at all.
                val running = CruTurn.live(m, ui)
                if (workings && m.workings.isNotEmpty()) WorkingsRow(m, running, opened, keys[i])
                if (m.speak.isNotEmpty() || m.show.isNotEmpty()) CruReply(
                    m.speak, m.show, m.at, replyStyle,
                    onSay = if (m.speak.isNotBlank() && ui.state.speaks()) ({ if (i == speakingAt) more.onStopSaying() else more.onSay(m.speak) }) else null,
                    speaking = i == speakingAt,
                    detailOpen = opened["d" + keys[i]] == true,
                    onDetail = { "d${keys[i]}".let { k -> opened[k] = opened[k] != true } },
                )
                // What the reply showed, under its words, as a Claude chat draws it (capability "voice-reply-media").
                if (m.media.isNotEmpty()) CruReplyMedia(m.media, more.services)
            }
        }
        if (thinking) item(key = "thinking") { ThinkingBubble() }
        // Each faded bubble has its own X: that phrase goes before it reaches Cru.
        if (queued.isNotEmpty()) item(key = "queued") { FadedBubble(queued, "Queued: Cru answers it next") { more.onDropLive(true) } }
        if (hearing.isNotEmpty()) item(key = "hearing") { FadedBubble(hearing, "", if (ui.state.cancellable) ({ more.onDropLive(false) }) else null) }
    }
}

/** The day's marker: "Today", "Yesterday", a weekday, "Mon 14 Dec" (phase 3 D17), mono 11/500 --t3, centred. */
@Composable
private fun DayMarker(text: String) {
    if (text.isEmpty()) return
    Text(text, style = DsType.MonoSmall, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(vertical = DsDimens.S1))
}

/** The owner's words, right, on --bg3: attached files and shared items as chips, then his words, then the time (HH:mm). */
@Composable
private fun OwnerBubble(text: String, at: Long, thumb: (suspend (String) -> androidx.compose.ui.graphics.ImageBitmap?)?) {
    Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
        Column(
            Modifier.fillMaxWidth(0.86f).wrapContentWidth(Alignment.End)
                .background(DsColors.Bg3, DsDimens.ShapeCard)
                .padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
        ) {
            SaidText(text, thumb, Alignment.End, DsType.Body.copy(color = DsColors.T1))
            if (at > 0) MessageTime(at, Modifier.padding(top = DsDimens.S05))
        }
    }
}

/** A message's time, as the web's .crv-m time: HH:mm (24 hours), Geist Mono 11 --t3, tabular. */
@Composable
private fun MessageTime(at: Long, modifier: Modifier = Modifier) {
    Text(hhmm(at), style = TimeStyle, modifier = modifier)
}

/** A faded bubble about to be sent (queued, or still being heard), its X just left of it: a tap and it is not sent. */
@Composable
private fun FadedBubble(text: String, note: String, onDrop: (() -> Unit)?) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) {
        if (onDrop != null) Box(
            Modifier.padding(end = DsDimens.S2).size(DsDimens.HSm).background(DsColors.Bg2, CircleShape).border(DsDimens.Hairline, DsColors.Line2, CircleShape)
                .clickable(onClickLabel = "Cancel this message", onClick = onDrop)
                .semantics { contentDescription = "Cancel this message: it is not sent" },
            contentAlignment = Alignment.Center,
        ) { DsIcon("x", size = DsDimens.IconBtn, tint = DsColors.T2) }
        Column(
            Modifier.weight(1f, fill = false).alpha(0.55f).background(DsColors.Bg3, DsDimens.ShapeCard).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
            horizontalAlignment = Alignment.End,
        ) {
            Text(text, style = DsType.Body.copy(color = DsColors.T1))
            if (note.isNotEmpty()) Text(note, style = DsType.Meta)
        }
    }
}

/**
 * Cru's reply, left: what it said in full, then what it only showed (Markdown) folded under a Details row
 * (CruDetails: opened in place, open when nothing was said); then its meta line: the time (HH:mm) and, at the
 * column's right edge, the speaker.
 */
@Composable
private fun CruReply(text: String, detail: String, at: Long, style: androidx.compose.ui.text.TextStyle, onSay: (() -> Unit)?, speaking: Boolean, detailOpen: Boolean, onDetail: () -> Unit) {
    Column(Modifier.fillMaxWidth()) {
        Column(Modifier.widthIn(max = ReplyMaxW)) {
            if (text.isNotEmpty()) Text(text, style = style)
            CruDetails(text, detail, detailOpen, onDetail, Modifier.padding(top = if (text.isNotEmpty()) DsDimens.S1 else 0.dp))
        }
        if (at > 0 || onSay != null) Row(Modifier.fillMaxWidth().padding(top = DsDimens.S05), verticalAlignment = Alignment.CenterVertically) {
            if (at > 0) MessageTime(at)
            androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
            if (onSay != null) SpeakerButton(speaking, onSay)
        }
    }
}

/**
 * A turn's workings (O7): one row, folded by default. Folded: a chevron, "Workings", the count in mono, the
 * turn's time at the right. While the turn runs: a spinner in the chevron's place and the step under way.
 * Opened: a row per step (its icon, Cru's words for it, how it ended); a step opens to its result.
 */
@Composable
private fun WorkingsRow(m: CruMsg, running: Boolean, opened: SnapshotStateMap<String, Boolean>, key: String) {
    // The turn over (or never live here): none of its steps runs any more, whatever order their events came in.
    val steps = CruTurn.steps(m, running)
    val open = opened[key] == true
    val live = running
    Column(Modifier.fillMaxWidth()) {
        CruFoldRow("Workings", if (steps.isNotEmpty()) CruWorkings.countWords(steps) else "", open, if (steps.isNotEmpty()) ({ opened[key] = !open }) else null, Modifier.fillMaxWidth(), live = live) {
            if (live) Text(CruWorkings.current(steps), style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            else androidx.compose.foundation.layout.Spacer(Modifier.weight(1f))
            if (m.at > 0) Text(hhmm(m.at), style = DsType.Meta.merge(DsType.Figures))
        }
        if (open) Column(Modifier.fillMaxWidth().padding(start = DsDimens.S5)) {
            for ((i, s) in steps.withIndex()) StepRow(s, opened, "$key#$i")
        }
    }
}

/** One step: its icon (13, by tool), Cru's words, and at the end "done", "failed" in --bad, or a short figure. Opens to its result. */
@Composable
private fun StepRow(s: CruStep, opened: SnapshotStateMap<String, Boolean>, key: String) {
    val open = opened[key] == true
    val canOpen = s.result.isNotBlank()
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = DsDimens.HSm)
                .clickable(enabled = canOpen, role = Role.Button, onClickLabel = if (open) "Hide the result" else "Show the result") { opened[key] = !open }
                .padding(horizontal = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            if (s.running) DsSpinner(Modifier.size(DsDimens.IconRow)) else DsIcon(CruWorkings.icon(s.tool), size = DsDimens.IconRow, tint = DsColors.T3)
            Text(s.what.ifEmpty { s.tool }, style = DsType.Desc.copy(color = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            val out = CruWorkings.outcome(s)
            if (out.isNotEmpty()) Text(out, style = DsType.Meta.merge(DsType.Figures).copy(color = if (s.ok == false) DsColors.Bad else DsColors.T3), maxLines = 1)
        }
        if (open && canOpen) Text(
            CruWorkings.resultLines(s),
            style = StepText,
            modifier = Modifier.fillMaxWidth().heightIn(max = StepMaxH).background(DsColors.Bg2, DsDimens.ShapeCtl)
                .verticalScroll(rememberScrollState()).padding(DsDimens.S2),
        )
    }
}

private fun hhmm(at: Long): String = java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date(at))

/** Cru is thinking: three still dots (6, --t3, 4 apart) where its reply will appear, as the web's .crv-typing. */
@Composable
private fun ThinkingBubble() {
    Row(
        Modifier.padding(vertical = DsDimens.S2).semantics { contentDescription = "Cru is thinking" },
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
    ) {
        for (k in 0 until 3) Box(Modifier.size(DsDimens.Dot).background(DsColors.T3, CircleShape))
    }
}

/**
 * The speaker beside one of Cru's replies: tap to hear it, tap again to stop. While this reply is being said
 * its two waves light in turn (a live state, only while speaking; still under reduced motion).
 */
@Composable
private fun SpeakerButton(speaking: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val paths = remember { (mv.obitech.crundi.ui.icons.IconPaths.all["speaking-head"] ?: emptyList()).map { androidx.compose.ui.graphics.vector.PathParser().parsePathString(it).toPath() } }
    val still = motionStill()
    // The waves move only while this reply is said and Cru's window is in front (stopped below RESUMED).
    val lifecycle by androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle.currentStateFlow.collectAsState()
    val front = lifecycle.isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED)
    val t = if (speaking && !still && front) rememberInfiniteTransition(label = "speaking").animateFloat(0f, 1f, infiniteRepeatable(tween(1100, easing = LinearEasing)), label = "waves") else null
    val color = if (speaking) DsColors.CruSpeak else DsColors.T3
    // The row icon button's size (24, the icon 13), as the web's speaker on the meta line.
    Box(
        modifier.size(DsDimens.IbRow).clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = if (speaking) "Cru is saying this: tap to stop" else "Say it aloud" },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(DsDimens.IbRowIcon)) {
            val k = size.minDimension / 24f
            val stroke = androidx.compose.ui.graphics.drawscope.Stroke(width = DsDimens.IconStroke, cap = androidx.compose.ui.graphics.StrokeCap.Round, join = androidx.compose.ui.graphics.StrokeJoin.Round)
            scale(k, k, pivot = androidx.compose.ui.geometry.Offset.Zero) {
                paths.forEachIndexed { i, p ->
                    val a = if (i == 0 || t == null) 1f else VoiceIndicators.wave(t.value, i - 1)
                    drawPath(p, color.copy(alpha = color.alpha * a), style = stroke)
                }
            }
        }
    }
}

/** The owner's message: its attached files and shared items as chips, then his words. */
@Composable
internal fun SaidText(text: String, thumb: (suspend (String) -> androidx.compose.ui.graphics.ImageBitmap?)?, align: Alignment.Horizontal, style: androidx.compose.ui.text.TextStyle) {
    val parts = remember(text) { CruAttach.parts(text) }
    Column(horizontalAlignment = align, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        val groups = ArrayList<List<SaidPart>>()
        for (p in parts) {
            val last = groups.lastOrNull()
            if (p is SaidPart.Chip && last != null && last.first() is SaidPart.Chip) groups[groups.size - 1] = last + p
            else groups.add(listOf(p))
        }
        for (g in groups) {
            val first = g.first()
            if (first is SaidPart.Words) Text(first.text, style = style)
            else ChipRow(g.filterIsInstance<SaidPart.Chip>(), thumb, Arrangement.spacedBy(DsDimens.S1, Alignment.End))
        }
    }
}

/** Chips for files (name · kind, a picture's thumbnail when it can be fetched) and shared items. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
internal fun ChipRow(chips: List<SaidPart.Chip>, thumb: (suspend (String) -> androidx.compose.ui.graphics.ImageBitmap?)?, arrangement: Arrangement.Horizontal) {
    androidx.compose.foundation.layout.FlowRow(horizontalArrangement = if (arrangement == Arrangement.Center) Arrangement.spacedBy(DsDimens.S1, Alignment.CenterHorizontally) else arrangement, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        for (c in chips) {
            val shape = RoundedCornerShape(DsDimens.RPill)
            Row(
                Modifier.widthIn(max = ShowChipMaxW).background(DsColors.Bg2, shape).border(DsDimens.Hairline, DsColors.Line2, shape)
                    .padding(horizontal = DsDimens.S15, vertical = DsDimens.IconTop),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
            ) {
                var img by remember(c.id) { mutableStateOf<androidx.compose.ui.graphics.ImageBitmap?>(null) }
                if (c.kind == "image" && c.id.isNotEmpty() && thumb != null) LaunchedEffect(c.id) { img = thumb(c.id) }
                val i = img
                if (i != null) androidx.compose.foundation.Image(i, null, Modifier.size(ShowPicture).background(DsColors.Bg3, DsDimens.ShapeKbd), contentScale = androidx.compose.ui.layout.ContentScale.Crop)
                else DsIcon(when { c.kind.isEmpty() -> "link"; c.kind == "image" -> "image"; c.kind == "video" -> "film"; c.kind == "audio" -> "music"; else -> "file" }, size = DsDimens.IconSm, tint = DsColors.T2)
                Text(
                    if (c.kind.isEmpty()) c.name else c.name + " · " + c.kind,
                    style = DsType.Meta.copy(color = DsColors.T1),
                    maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

// ─── Its own sizes ───

private val TimeStyle = DsType.MonoSmall.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Normal, lineHeight = 15.4.sp)
/** What a step read or wrote. */
private val StepText = DsType.Figures.copy(fontSize = 12.sp, lineHeight = 18.sp, color = DsColors.T2)
private val ReplyMaxW = 640.dp
private val StepMaxH = 216.dp
/** A thing shown with a message. */
private val ShowChipMaxW = 220.dp
private val ShowPicture = 22.dp
