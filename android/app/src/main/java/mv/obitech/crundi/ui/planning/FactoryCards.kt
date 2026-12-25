package mv.obitech.crundi.ui.planning

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.withStyle
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.FactoryRun
import mv.obitech.crundi.api.model.RunFigures
import mv.obitech.crundi.api.model.ViewRow
import mv.obitech.crundi.api.model.WaitItem
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsListCardRow
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsStat
import mv.obitech.crundi.ui.ds.DsStatTiles
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.DsTree
import mv.obitech.crundi.ui.ds.DsTreeItem
import mv.obitech.crundi.ui.ds.DsUnread
import mv.obitech.crundi.ui.ds.DsWorkTimer
import mv.obitech.crundi.ui.ds.dsWorkTime
import mv.obitech.crundi.ui.theme.DsChatCards
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The run's shared pieces (spec 3.4.4, 3.4.5, 3.6, 3.9), drawn from the server's view ('factory-run-view'):
 * the cards of what the run waits on the person for (the web's app/vendor/crundi-factory-cards.js, same words and
 * states), the Waiting for you card, the Time / Handoffs / Cost tiles and the run's tree. Nothing here ticks unless
 * a clock in it runs (a figure or a row with since), and then only that text; in pictures it stands still.
 */

// ─── Words (the web's, word for word) ───

object FactoryWords {
    /** A trigger's factory that is gone, in the picker; and what Save asks then. */
    const val NO_LONGER_THERE = "No longer there"
    const val PICK_ANOTHER = "This factory is no longer there: pick another"

    fun sentence(s: String): String { val t = s.trim(); return if (t.isEmpty()) "" else if (t.last() in ".!?…") t else "$t." }

    /** "Panel dev, in Web shell, wants to run a command": the server's [WaitItem.head], else made from who and dept or the sub line. */
    fun permHead(w: WaitItem): String {
        if (w.head.isNotEmpty()) return w.head
        var who = w.who
        var dept = w.dept
        if (who.isEmpty() && w.sub.isNotEmpty()) { val parts = w.sub.split(", "); who = parts.firstOrNull().orEmpty(); if (dept.isEmpty()) dept = parts.drop(1).joinToString(", ") }
        val what = if (w.secret) "wants to use a secret" else if (w.mono.isNotEmpty()) "wants to run a command" else "asks for permission"
        if (who.isEmpty()) return w.title.ifEmpty { "A team member $what" }
        return who + (if (dept.isNotEmpty()) ", in $dept," else "") + " " + what
    }

    /** "In apps/web. Passed up by Web lead, who cannot allow commands in this run.": the server's sentence as it is, else made. */
    fun permWhy(w: WaitItem): String {
        val why = w.why.trim()
        if (why.startsWith("In ") || why.startsWith("Passed up by ")) return why
        val out = mutableListOf<String>()
        if (w.cwd.isNotEmpty()) out += "In ${w.cwd}."
        val by = w.passedBy
        if (by.isNotEmpty() && why.isNotEmpty() && why.startsWith("$by ")) out += "Passed up by $by, who " + sentence(why.substring(by.length + 1))
        else {
            if (by.isNotEmpty()) out += "Passed up by $by."
            if (why.isNotEmpty()) out += sentence(why)
        }
        return out.joinToString(" ")
    }

    /** The one-line cards' button: what it does, its word and its icon. */
    data class LineAct(val action: String, val label: String, val icon: String)
    private val ACTIONS = mapOf(
        "secret" to LineAct("unlock", "Unlock", "key"),
        "cap" to LineAct("carry-on", "Let it carry on", "play"),
        "crash" to LineAct("recover", "Recover", "rotate-ccw"),
        "finish" to LineAct("open", "Open the result", "flag"),
        "pc-away" to LineAct("move", "Move to this server", "server"),
    )
    fun lineAct(w: WaitItem): LineAct {
        val a = ACTIONS[w.kind] ?: LineAct(w.action.ifEmpty { "open" }, "Open", "chevron-right")
        return a.copy(action = w.action.ifEmpty { a.action }, label = w.label.ifEmpty { a.label })
    }
    /** The pressed button's echo while its answer goes. */
    fun busy(key: String): String = when (key) {
        "allow-once", "allow-run" -> "Allowing…"; "deny" -> "Denying…"; "unlock" -> "Unlocking…"; "carry-on" -> "Carrying on…"
        "recover" -> "Recovering…"; "open" -> "Opening…"; "move" -> "Moving…"; else -> "Sending…"
    }
    const val FAILED = "That did not go through. Try again."

    /** The Waiting card's row icon. */
    fun rowIcon(kind: String) = when (kind) { "permission" -> "shield"; "ask" -> "ask"; "secret" -> "key"; "finish" -> "flag"; "pc-away" -> "server"; else -> "alert-triangle" }

    fun money(usd: Double) = "$" + "%.2f".format(java.util.Locale.ROOT, usd)

    data class Figures(val time: String, val timeOf: String, val handoffs: String, val handoffsOf: String, val cost: String)
    /** Time, Handoffs, Cost (O4) at [now]: the clock grows only while [RunFigures.since] is set. */
    fun figures(f: RunFigures, now: Long): Figures = Figures(
        time = dsWorkTime(if (f.since != null) now - f.since else f.elapsedMs),
        timeOf = if (f.maxMinutes > 0) "of " + dsWorkTime(f.maxMinutes * 60_000L) else "",
        handoffs = f.handoffs.toString(),
        handoffsOf = if (f.maxHandoffs > 0) "of ${f.maxHandoffs}" else "",
        cost = money(f.costUsd),
    )
    /** "Time 1:52:10 of 8:00:00 · Handoffs 34 of 200 · $18.40" (the phone's info line). */
    fun infoLine(f: RunFigures, now: Long): String {
        val w = figures(f, now)
        return "Time ${w.time}" + (if (w.timeOf.isNotEmpty()) " ${w.timeOf}" else "") + " · Handoffs ${w.handoffs}" + (if (w.handoffsOf.isNotEmpty()) " ${w.handoffsOf}" else "") + " · ${w.cost}"
    }

    /** "Waiting for you: allow `pnpm build` and 1 more", or null when nothing waits. */
    fun waitLine(waiting: List<WaitItem>): AnnotatedString? {
        val w = waiting.firstOrNull() ?: return null
        val more = waiting.size - 1
        return buildAnnotatedString {
            when (w.kind) {
                "permission" -> { append("Waiting for you: allow "); withStyle(SpanStyle(fontFamily = DsType.Mono)) { append(w.mono.ifEmpty { w.title.ifEmpty { "a command" } }) } }
                "ask" -> append("Waiting for your answer: " + w.title.ifEmpty { w.prompt.ifEmpty { "a question" } })
                "crash" -> append("Crashed: " + w.sub.ifEmpty { "recover it to carry on" })
                else -> append("Waiting for you: " + w.title.ifEmpty { "a decision" })
            }
            if (more > 0) append(" and $more more")
        }
    }

    /** The run's short id: the server's (UAT WC-1, on the summary and its view), never one made here; "" from an older server. */
    fun short(r: FactoryRun) = r.short.ifEmpty { r.view?.short.orEmpty() }

    /** "Ask me, in the Owner branch", else the item's sub, else "Ask me". */
    fun askHead(w: WaitItem) = if (w.branch?.name.orEmpty().isNotEmpty()) "Ask me, in the ${w.branch?.name} branch" else w.sub.ifEmpty { "Ask me" }

    /** The Waiting card's row: "Allow `cmd`" for a permission, else the title or the prompt. */
    fun rowTitle(w: WaitItem): AnnotatedString = buildAnnotatedString {
        if (w.kind == "permission" && w.mono.isNotEmpty()) { append("Allow "); withStyle(SpanStyle(fontFamily = DsType.Mono, fontSize = mv.obitech.crundi.ui.ds.DsPlanningDimens.WaitRowMono)) { append(w.mono) } }
        else append(w.title.ifEmpty { w.prompt })
    }
    fun rowSub(w: WaitItem) = if (w.kind == "ask") w.sub.ifEmpty { "Ask me" } + ". Answer in the Director’s chat" else w.sub
}

/**
 * What the Director's docked chat shows in its band: the run's waiting items less the Director's own requests
 * (decision 22), which that chat already shows as its own permission prompt. The run's Waiting list, the line
 * and the counts keep them.
 */
fun bandItems(waiting: List<WaitItem>): List<WaitItem> = waiting.filterNot { it.own }

// ─── Answers ───

/** What the person answered a waiting item with. */
sealed interface WaitAnswer {
    data class Permission(val allow: Boolean, val scope: String = "once") : WaitAnswer
    data class Ask(val replyId: String? = null, val note: String = "", val other: String? = null, val skip: Boolean = false) : WaitAnswer
    data class Line(val action: String) : WaitAnswer
}

/**
 * Answers a run's waiting items through the API, the web bench's answer(): a permission needs the server's
 * 'factory-person-permission' (else the words that the Director answers it); an ask goes as reply, other or skip;
 * carry on is resume, recover a recover with no note, move the PC's steps here; Unlock and Open the result open the
 * Director's chat ([openChat]). Throws with the server's words when it fails.
 */
class WaitAnswers(
    private val api: mv.obitech.crundi.api.FactoriesApi,
    private val capabilities: Set<String>,
    private val openChat: (chatId: String) -> Unit,
) {
    suspend fun answer(run: FactoryRun, w: WaitItem, a: WaitAnswer) {
        when (a) {
            is WaitAnswer.Permission -> {
                if (mv.obitech.crundi.api.FactoriesApi.Caps.PERSON_PERMISSION !in capabilities) throw IllegalStateException(mv.obitech.crundi.api.FactoriesApi.NOT_HERE)
                api.personPermission(run.id, w.id, a.allow, a.scope)
            }
            is WaitAnswer.Ask -> api.answerAsk(run.id, w.tokenId, a.replyId, a.note, a.other, a.skip)
            is WaitAnswer.Line -> when (a.action) {
                "carry-on" -> api.resume(run.id)
                "recover" -> api.recover(run.id, null)
                "move" -> api.moveToServer(run.id, w.workerId.ifEmpty { run.pcsAway.firstOrNull()?.workerId.orEmpty() })
                else -> openChat(run.managerChatId)
            }
        }
    }
}

/** One card's answering: one at a time, the pressed button's key, the failure's words; answered, it stays still until the next data. */
private class CardState {
    var busyKey by mutableStateOf<String?>(null)
    var answered by mutableStateOf(false)
    var alert by mutableStateOf<String?>(null)
    val locked get() = busyKey != null || answered
}

/** Why an answer did not go through: the server's own words when it has them. */
private fun refusal(e: Throwable): String = mv.obitech.crundi.api.errorText(e).ifBlank { FactoryWords.FAILED }

@Composable
private fun rememberAnswer(w: WaitItem, onAnswer: suspend (WaitItem, WaitAnswer) -> Unit): Pair<CardState, (String, WaitAnswer) -> Unit> {
    // Keyed by the whole item: new data (a changed item) makes a fresh card, as the web redraws on a changed signature.
    val st = remember(w) { CardState() }
    val scope = rememberCoroutineScope()
    val go: (String, WaitAnswer) -> Unit = { key, a ->
        if (!st.locked) {
            st.busyKey = key
            st.alert = null
            scope.launch {
                val r = runCatching { onAnswer(w, a) }
                st.busyKey = null
                r.onSuccess { st.answered = true }.onFailure { st.alert = refusal(it) }
            }
        }
    }
    return st to go
}

@Composable
private fun CardAlert(st: CardState) {
    val text = st.alert ?: return
    Row(
        Modifier.fillMaxWidth().padding(top = DsDimens.S2).background(DsColors.BadDim, DsDimens.ShapeAlert).padding(horizontal = DsDimens.AlertPadH, vertical = DsDimens.AlertPadV)
            .semantics { liveRegion = LiveRegionMode.Assertive },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.AlertGap),
    ) {
        DsIcon("alert-triangle", size = DsDimens.AlertIcon, tint = DsColors.Bad)
        Text(text, style = DsType.Desc.copy(color = DsColors.T1), modifier = Modifier.weight(1f))
        DsIconButton("x", "Dismiss", { st.alert = null }, row = true)
    }
}

/**
 * The cards of what a run waits on the person for, 8 apart (the web's CrundiFactoryCards.render): a permission
 * card, the Ask me card, and a one-line alert for the rest. [only] keeps those kinds; [onOpen] makes a
 * permission's head open the asker's chat.
 */
@Composable
fun FactoryWaitCards(
    waiting: List<WaitItem>,
    onAnswer: suspend (WaitItem, WaitAnswer) -> Unit,
    modifier: Modifier = Modifier,
    only: Set<String>? = null,
    onOpen: ((WaitItem) -> Unit)? = null,
) {
    val list = waiting.filter { it.kind.isNotEmpty() && (only == null || it.kind in only) }
    if (list.isEmpty()) return
    Column(modifier.fillMaxWidth().testTag("fac-cards"), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        list.distinctBy { it.key }.forEach { w ->
            androidx.compose.runtime.key(w.key) {
                when (w.kind) {
                    "permission" -> PermissionWaitCard(w, onAnswer, onOpen)
                    "ask" -> AskWaitCard(w, onAnswer)
                    else -> LineWaitCard(w, onAnswer)
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PermissionWaitCard(w: WaitItem, onAnswer: suspend (WaitItem, WaitAnswer) -> Unit, onOpen: ((WaitItem) -> Unit)? = null) {
    val (st, go) = rememberAnswer(w, onAnswer)
    Column(
        Modifier.fillMaxWidth().alpha(if (st.answered) ANSWERED else 1f)
            .background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)
            .padding(DsDimens.Hairline + DsDimens.CardPad).testTag("fac-perm"),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsIcon("shield", size = DsDimens.AlertIcon, tint = DsColors.Warn, modifier = Modifier.padding(top = DsDimens.S05 + DsDimens.Hairline))
            Text(
                FactoryWords.permHead(w), style = DsType.CardTitle.copy(lineHeight = DsType.Label.lineHeight),
                modifier = Modifier.weight(1f).semantics { heading() }
                    .then(if (onOpen != null) Modifier.clickable(role = Role.Button, onClick = { onOpen(w) }) else Modifier),
            )
        }
        if (w.mono.isNotEmpty()) Text(
            w.mono, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T1),
            modifier = Modifier.padding(top = DsDimens.S2).fillMaxWidth().background(DsColors.Bg0, DsDimens.ShapeCtl)
                .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
        ) else if (w.title.isNotEmpty()) Text(w.title, style = DsType.Desc.copy(color = DsColors.T1), modifier = Modifier.padding(top = DsDimens.S1))
        val why = FactoryWords.permWhy(w)
        if (why.isNotEmpty()) Text(why, style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.padding(top = DsDimens.S2))
        FlowRow(Modifier.padding(top = DsDimens.S3), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            fun word(key: String, label: String) = if (st.busyKey == key) FactoryWords.busy(key) else label
            DsButton(word("allow-once", "Allow once"), { go("allow-once", WaitAnswer.Permission(true, "once")) }, small = true, busy = st.busyKey == "allow-once", enabled = !st.locked)
            if (!w.secret && w.canRule != false) DsButton(word("allow-run", "Allow for this run"), { go("allow-run", WaitAnswer.Permission(true, "run")) }, variant = DsButtonVariant.Ghost, small = true, busy = st.busyKey == "allow-run", enabled = !st.locked)
            DsButton(word("deny", "Deny"), { go("deny", WaitAnswer.Permission(false, "once")) }, variant = DsButtonVariant.GhostDanger, small = true, busy = st.busyKey == "deny", enabled = !st.locked)
        }
        CardAlert(st)
    }
}

/** The Ask me card: the chat's question card, its choices numbered keycaps with their hint, a pencil note per choice; "Something else" and Skip only when the item offers them. */
@Composable
fun AskWaitCard(w: WaitItem, onAnswer: suspend (WaitItem, WaitAnswer) -> Unit) {
    val (st, go) = rememberAnswer(w, onAnswer)
    var noteFor by remember(w) { mutableStateOf("") }
    var note by remember(w) { mutableStateOf("") }
    var other by remember(w) { mutableStateOf("") }
    val phone = LocalPhone()
    Column(
        Modifier.fillMaxWidth().alpha(if (st.answered) ANSWERED else 1f).testTag("fac-ask")
            .background(DsColors.Bg2, DsChatCards.ShapeQ).border(DsDimens.Hairline, DsColors.Line, DsChatCards.ShapeQ)
            .padding(DsDimens.Hairline + DsChatCards.QPad),
    ) {
        Row(Modifier.heightIn(min = DsChatCards.QMetaMinH).padding(bottom = DsDimens.S2), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsIcon("ask", size = DsDimens.IconRow, tint = DsColors.T3)
            Text(FactoryWords.askHead(w), style = DsType.Meta, maxLines = 1)
        }
        Text(w.prompt.ifEmpty { w.title }, style = if (phone) DsChatCards.QTitlePhone else DsChatCards.QTitle, modifier = Modifier.padding(bottom = DsChatCards.QTitleGap).semantics { heading() })
        w.replies.forEachIndexed { i, rp ->
            val picked = noteFor == rp.id
            if (i > 0) Box(Modifier.fillMaxWidth().heightIn(min = DsDimens.Hairline, max = DsDimens.Hairline).background(if (picked || w.replies[i - 1].id == noteFor) Color.Transparent else DsColors.Line))
            Column(Modifier.fillMaxWidth().background(if (picked) DsColors.Selected else Color.Transparent, DsChatCards.ShapeQOpt)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Row(
                        Modifier.weight(1f).heightIn(min = DsChatCards.QOptMinH)
                            .clickable(enabled = !st.locked, role = Role.Button) {
                                if (noteFor.isNotEmpty() && noteFor != rp.id) noteFor = rp.id
                                else go("ask", WaitAnswer.Ask(replyId = rp.id, note = if (picked) note.trim() else ""))
                            }
                            .padding(start = DsChatCards.QOptPadH, top = DsChatCards.QOptPadV, bottom = DsChatCards.QOptPadV),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsChatCards.QKeyGap),
                    ) {
                        Box(Modifier.size(DsChatCards.QKey).background(if (picked) DsColors.Bg2 else DsColors.Bg3, DsChatCards.ShapeQKey), contentAlignment = Alignment.Center) {
                            if (picked) DsIcon("check", size = DsChatCards.QKeyIcon, tint = DsColors.T1) else if (i < 9) Text("${i + 1}", style = DsChatCards.QKeyText)
                        }
                        Column(Modifier.weight(1f)) {
                            Text(if (st.busyKey == "ask" && picked) FactoryWords.busy("ask") else rp.label, style = DsChatCards.QLabel)
                            if (rp.hint.isNotEmpty()) Text(rp.hint, style = DsChatCards.QDesc)
                        }
                    }
                    DsIconButton("pencil", "Add a note to this choice", { noteFor = rp.id }, row = true, on = picked, enabled = !st.locked, modifier = Modifier.padding(horizontal = DsDimens.S1))
                }
                if (picked) Box(Modifier.padding(start = DsChatCards.QOptPadH + DsChatCards.QNoteStart, end = DsChatCards.QOptPadH, top = DsChatCards.QNoteTop, bottom = DsChatCards.QNoteBottom)) {
                    DsTextField(
                        note, { note = it }, placeholder = "Note for the team about this choice", enabled = !st.locked,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                        keyboardActions = KeyboardActions(onSend = { go("ask", WaitAnswer.Ask(replyId = rp.id, note = note.trim())) }),
                        modifier = Modifier.fillMaxWidth(),
                        trailing = { DsIconButton("x", "Remove the note", { note = ""; noteFor = "" }, row = true) },
                    )
                }
            }
        }
        if (w.other || w.skip) {
            Box(Modifier.fillMaxWidth().heightIn(min = DsDimens.Hairline, max = DsDimens.Hairline).background(DsColors.Line))
            Row(
                Modifier.fillMaxWidth().heightIn(min = DsChatCards.QOptMinH).padding(top = DsChatCards.QOptPadV),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsChatCards.QKeyGap),
            ) {
                if (w.other) {
                    Box(Modifier.size(DsChatCards.QKey).background(DsColors.Bg3, DsChatCards.ShapeQKey), contentAlignment = Alignment.Center) { DsIcon("pencil", size = DsChatCards.QKeyIcon, tint = DsColors.T2) }
                    BasicTextField(
                        other, { other = it }, enabled = !st.locked, singleLine = true, textStyle = DsChatCards.QElse, cursorBrush = SolidColor(DsColors.T1),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                        keyboardActions = KeyboardActions(onSend = { if (other.isNotBlank()) go("ask", WaitAnswer.Ask(other = other.trim())) }),
                        modifier = Modifier.weight(1f).semantics { contentDescription = "Something else" },
                        decorationBox = { inner -> Box(contentAlignment = Alignment.CenterStart) { if (other.isEmpty()) Text("Something else", style = DsChatCards.QElse.copy(color = DsColors.T3), maxLines = 1); inner() } },
                    )
                } else Box(Modifier.weight(1f))
                Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalAlignment = Alignment.CenterVertically) {
                    if (w.skip) DsButton(if (st.busyKey == "skip") FactoryWords.busy("ask") else "Skip", { go("skip", WaitAnswer.Ask(skip = true)) }, variant = DsButtonVariant.Ghost, small = true, busy = st.busyKey == "skip", enabled = !st.locked)
                    if (w.other && other.isNotBlank()) DsButton(if (st.busyKey == "other") FactoryWords.busy("ask") else "Send", { go("other", WaitAnswer.Ask(other = other.trim())) }, variant = DsButtonVariant.Primary, small = true, busy = st.busyKey == "other", enabled = !st.locked)
                }
            }
        }
        CardAlert(st)
    }
}

/** The rest: a secret's PIN (Unlock), a limit hit (Let it carry on), a crash (Recover), the finished run (Open the result), a PC away (Move to this server). */
@Composable
fun LineWaitCard(w: WaitItem, onAnswer: suspend (WaitItem, WaitAnswer) -> Unit) {
    val (st, go) = rememberAnswer(w, onAnswer)
    val a = FactoryWords.lineAct(w)
    val tone = when (w.kind) { "finish" -> DsAlertTone.Done; "secret", "cap", "pc-away" -> DsAlertTone.Warn; else -> DsAlertTone.Bad }
    val text = buildAnnotatedString {
        withStyle(SpanStyle(color = DsColors.T1)) { append(w.title) }
        if (w.sub.isNotEmpty()) { append(" "); withStyle(SpanStyle(color = DsColors.T2)) { append(w.sub) } }
    }
    Column(Modifier.fillMaxWidth().alpha(if (st.answered) ANSWERED else 1f).testTag("fac-wait-${w.kind}")) {
        DsAlertLine(
            tone, text,
            actionLabel = if (st.busyKey != null) FactoryWords.busy(a.action) else a.label,
            onAction = { go(a.action, WaitAnswer.Line(a.action)) },
            icon = when (w.kind) { "finish" -> "flag"; "secret" -> "key"; else -> "alert-triangle" },
            actionIcon = null, actionBusy = st.busyKey != null, actionEnabled = !st.locked,
        )
        CardAlert(st)
    }
}

private const val ANSWERED = .55f

@Composable
private fun LocalPhone(): Boolean = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp <= DsDimens.PhoneMaxWidth.value

// ─── The Waiting for you card (3.4.5, 3.6): one row each, its action at the end ───

/**
 * "Waiting for you" and the count, a row per item: the kind's icon, "Allow `cmd`" or the title over its sub, and
 * Allow once / the line action; an Ask me row opens the Director's chat ([onOpenChat]). Empty: nothing.
 */
@Composable
fun WaitingForYouCard(
    waiting: List<WaitItem>,
    onAnswer: suspend (WaitItem, WaitAnswer) -> Unit,
    onOpenChat: (WaitItem) -> Unit,
    modifier: Modifier = Modifier,
    onError: (String) -> Unit = {},
) {
    if (waiting.isEmpty()) return
    DsListCard("Waiting for you", modifier.fillMaxWidth().testTag("fac-wcard"), count = waiting.size.toString(), warn = true) {
        waiting.distinctBy { it.key }.forEach { w ->
            androidx.compose.runtime.key(w.key) {
                if (w.kind == "ask") {
                    DsListCardRow(FactoryWords.rowTitle(w), sub = FactoryWords.rowSub(w), icon = FactoryWords.rowIcon(w.kind), iconTint = DsColors.Warn, onClick = { onOpenChat(w) },
                        action = { DsIcon("chevron-right", size = DsDimens.IconRow, tint = DsColors.T3) })
                } else {
                    var busy by remember(w) { mutableStateOf(false) }
                    val scope = rememberCoroutineScope()
                    val label = if (w.kind == "permission") "Allow once" else FactoryWords.lineAct(w).label
                    val ans: WaitAnswer = if (w.kind == "permission") WaitAnswer.Permission(true, "once") else WaitAnswer.Line(FactoryWords.lineAct(w).action)
                    DsListCardRow(
                        FactoryWords.rowTitle(w), sub = FactoryWords.rowSub(w).ifEmpty { null }, icon = FactoryWords.rowIcon(w.kind), iconTint = DsColors.Warn,
                        action = {
                            DsButton(label, {
                                if (!busy) { busy = true; scope.launch { runCatching { onAnswer(w, ans) }.onFailure { onError(refusal(it)) }; busy = false } }
                            }, small = true, busy = busy, enabled = !busy)
                        },
                    )
                }
            }
        }
    }
}

// ─── Tiles: Time, Handoffs, Cost (O4) ───

/** The clock at a second's grain while [live], else still; nothing runs in pictures. The shared tick (D10), read where the figures are drawn. */
@Composable
fun rememberRunNow(live: Boolean, now: () -> Long = System::currentTimeMillis): Long = mv.obitech.crundi.ui.ds.rememberDsNow(live, now)

/** The three tiles; the Time tile's clock runs only while the figures say since. */
@Composable
fun RunTiles(f: RunFigures, modifier: Modifier = Modifier, now: Long? = null) {
    val clock = now ?: rememberRunNow(f.since != null)
    val w = FactoryWords.figures(f, clock)
    DsStatTiles(
        listOf(DsStat("Time", w.time, w.timeOf.ifEmpty { null }), DsStat("Handoffs", w.handoffs, w.handoffsOf.ifEmpty { null }), DsStat("Cost", w.cost)),
        modifier.testTag("fac-tiles"),
    )
}

// ─── The tree (1.5.3): the view's rows, folded as the person left them ───

/** A row shows unless a parent above it is folded; [folds] by row id override the row's own open. */
fun shownRows(rows: List<ViewRow>, folds: Map<String, Boolean>): List<Pair<ViewRow, Boolean>> {
    val byId = rows.associateBy { it.id }
    fun openOf(r: ViewRow) = folds[r.id] ?: r.open
    val out = mutableListOf<Pair<ViewRow, Boolean>>()
    rows@ for (r in rows) {
        var inDept = false
        var p = byId[r.parent]
        var guard = 0
        while (p != null && guard < 64) {
            if (!openOf(p)) continue@rows
            if (p.kind == "department") inDept = true
            p = byId[p.parent]; guard++
        }
        out += r to inDept
    }
    return out
}

/** The default icon of a row's kind (the web's TREE_ICON). */
fun treeIcon(kind: String) = when (kind) { "director", "manager", "department" -> "crown"; "branch" -> "branch"; "ask" -> "ask"; else -> "user" }

/** A view row as the design system's tree item. */
fun treeItem(r: ViewRow, rows: List<ViewRow>, folds: Map<String, Boolean>, inDept: Boolean): DsTreeItem {
    val hasKids = rows.any { it.parent == r.id }
    val st = r.state
    val idle = st != null && st.dot == "idle" && st.since == null && !st.tick && st.text.isEmpty()
    return DsTreeItem(
        key = r.id, name = r.name, level = r.level, icon = r.icon.ifEmpty { treeIcon(r.kind) },
        iconTint = when (r.kind) { "director" -> DsColors.Warn; "manager", "department" -> DsColors.Accent; else -> null },
        kind = r.k.ifEmpty { null }, sub = r.sub.ifEmpty { null }, subWarn = r.subTone == "warn" || r.subTone == "bad",
        dept = r.kind == "department", inFrame = inDept, idle = idle, children = hasKids, open = hasKids && (folds[r.id] ?: r.open),
    )
}

/** The rows with children (Open all / Close all set each). */
fun foldable(rows: List<ViewRow>): List<String> { val kids = rows.map { it.parent }.toSet(); return rows.filter { it.id in kids }.map { it.id } }

/** How many departments and branches the head counts (the web's). */
fun deptCount(rows: List<ViewRow>) = rows.count { it.kind == "department" || (it.level == 1 && (it.kind == "branch" || it.kind == "ask")) }

/**
 * "Departments and branches" with Open all and Close all, then the tree. [onFold] keeps a row's fold (the screen
 * remembers them per run); [onPick] opens a row's chat or step.
 */
@Composable
fun RunTree(
    rows: List<ViewRow>,
    folds: Map<String, Boolean>,
    onFold: (Map<String, Boolean>) -> Unit,
    onPick: (ViewRow) -> Unit,
    modifier: Modifier = Modifier,
    title: String = "Departments and branches",
    /** The head with its count and Open all / Close all; the phone's panel leaves it out, as the web's. */
    head: Boolean = true,
) {
    Column(modifier.fillMaxWidth()) {
        if (head) DsSectionHead(title, count = deptCount(rows).toString(), end = {
            DsIconButton("max", "Open all", { onFold(folds + foldable(rows).associateWith { true }) }, row = true)
            DsIconButton("min", "Close all", { onFold(folds + foldable(rows).associateWith { false }) }, row = true)
        })
        val shown = remember(rows, folds) { shownRows(rows, folds).map { (r, d) -> treeItem(r, rows, folds, d) } }
        val byId = remember(rows) { rows.associateBy { it.id } }
        DsTree(
            shown, Modifier.fillMaxWidth().testTag("fac-tree"),
            onToggle = { it2 -> onFold(folds + (it2.key to !it2.open)) },
            onOpen = { it2 -> byId[it2.key]?.let(onPick) },
            end = { it2 -> byId[it2.key]?.let { RowState(it) } },
        )
    }
}

/** A row's state at its end: unread, or the dot, its timer from since (--warn when waiting), its words, then a tag and a done mark. */
@Composable
private fun androidx.compose.foundation.layout.RowScope.RowState(r: ViewRow) {
    val st = r.state ?: return
    if (st.dot == "unread") DsUnread(word = st.text.ifEmpty { "Unread" })
    else {
        when (st.dot) {
            "live" -> DsStatusDot(DsDotKind.Ok, live = true, label = "Working")
            "ok" -> DsStatusDot(DsDotKind.Ok)
            "warn" -> DsStatusDot(DsDotKind.Warn)
            "bad" -> DsStatusDot(DsDotKind.Bad)
            "parked" -> DsStatusDot(DsDotKind.Parked)
            "idle" -> if (!st.tick) DsStatusDot(DsDotKind.Parked)
        }
        if (st.since != null) DsWorkTimer(st.since, Modifier.semantics { })
        if (st.text.isNotEmpty()) Text(st.text, maxLines = 1)
    }
    if (st.tag.isNotEmpty()) DsTag(st.tag)
    if (st.tick) DsIcon("check", size = DsDimens.IconRow, tint = DsColors.T3)
}
