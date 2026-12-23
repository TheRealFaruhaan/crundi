package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.theme.DsTextLook
import mv.obitech.crundi.ui.components.ownScrollBox
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.Question
import mv.obitech.crundi.ui.components.MarkdownText
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.dsFocusRing
import mv.obitech.crundi.ui.theme.DsChatCards
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

// ─── Every card ───

/**
 * The border of a card in the log: --line, and --line-2 for the one moment
 * a wait line's press brings it into view ([LocalChatFlash], 600 ms). One
 * change of colour each way, then still: nothing runs while it rests.
 */
@Composable
internal fun chatCardBorder(entryId: String): Color {
    val flashing = entryId.isNotEmpty() && LocalChatFlash.current == entryId
    val c by animateColorAsState(if (flashing) DsChatCards.FlashBorder else DsColors.Line, tween(DsMotion.Fast), label = "card-flash")
    return c
}

/** The design system's card for the log: --bg2, 1 px --line (or the flash), radius 12, padding 12, its parts 8 apart. */
@Composable
private fun ChatCard(entryId: String, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    DsTheme {
        Column(
            modifier.fillMaxWidth()
                .background(DsColors.Bg2, DsDimens.ShapeCard)
                .border(DsDimens.Hairline, chatCardBorder(entryId), DsDimens.ShapeCard)
                .padding(DsDimens.Hairline + DsDimens.CardPad),
            verticalArrangement = Arrangement.spacedBy(DsChatCards.Gap),
            content = content,
        )
    }
}

@Composable private fun CardTitle(t: String) = Text(t, style = DsType.CardTitle, modifier = Modifier.semantics { heading() })
@Composable private fun CardWords(t: String) = Text(t, style = DsType.Desc)

/** The mono block of a command or an input: --bg0, radius 8, at most 12 lines, then it scrolls. */
@Composable
private fun CardPre(text: String) {
    val style = DsChatCards.Code
    val line = with(androidx.compose.ui.platform.LocalDensity.current) { style.lineHeight.toDp() }
    SelectionContainer {
        Box(
            Modifier.fillMaxWidth().background(DsColors.Bg0, DsChatCards.ShapePre)
                .heightIn(max = line * DsChatCards.PreMaxLines + DsChatCards.PrePadV * 2)
                .ownScrollBox().verticalScroll(rememberScrollState())
                .padding(horizontal = DsChatCards.PrePadH, vertical = DsChatCards.PrePadV),
        ) { Text(text, style = style) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CardButtons(content: @Composable () -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(DsChatCards.ButtonGap), verticalArrangement = Arrangement.spacedBy(DsChatCards.ButtonGap)) { content() }
}

// ─── Permission ───

/** The input a permission request shows: the command alone for Bash, else the input as JSON. */
internal fun permissionInput(e: ChatEntry): String {
    val cmd = (e.input["command"] as? JsonPrimitive)?.contentOrNull
    if (cmd != null && e.input.size <= 3) return cmd + ((e.input["description"] as? JsonPrimitive)?.contentOrNull?.let { "\n\n# $it" } ?: "")
    return truncate(prettyJson(e.input), 2500)
}

/** Answered by Cru, the voice assistant (the server marks the card answeredBy "cru"). */
fun byCru(e: ChatEntry): Boolean = (e.raw["answeredBy"] as? JsonPrimitive)?.contentOrNull == "cru"

/** What an answered permission card's line says after the tool's name: "allowed", "always allowed", "denied", "never answered". */
internal fun permissionOutcome(e: ChatEntry): String {
    val closed = e.status == "unanswered" || e.status == "cancelled"
    val always = (e.raw["always"] as? JsonPrimitive)?.let { it.booleanOrNull == true || it.contentOrNull == "session" } == true
    return when { e.status == "denied" -> "denied"; closed -> "never answered"; always -> "always allowed"; else -> "allowed" }
}

/** Allow, Allow always, Deny: the CLI's own choices (build spec 3, 3.2.1). */
@Composable
fun PermissionCard(e: ChatEntry, actions: EntryActions, busy: Boolean = false) {
    val name = e.displayName.ifEmpty { e.toolName }
    if (e.status != "pending") {
        // Answered: one plain line, no frame (the web's cc-ansline): the tool's name --t2, then what became
        // of it --t1, " by Cru" --t3; a closed ask says what it wanted, " · <title>" --t3.
        val closed = e.status == "unanswered" || e.status == "cancelled"
        DsTheme {
            Text(buildAnnotatedString {
                withStyle(SpanStyle(color = DsColors.T2)) { append(name) }
                append(" ")
                withStyle(SpanStyle(color = DsColors.T1)) { append(permissionOutcome(e)) }
                if (byCru(e) && !closed) withStyle(SpanStyle(color = DsColors.T3)) { append(" by Cru") }
                if (closed && e.title.isNotEmpty()) withStyle(SpanStyle(color = DsColors.T3)) { append(" · " + e.title) }
            }, style = DsType.Desc, modifier = Modifier.fillMaxWidth().testTag("perm-answered"))
        }
        return
    }
    ChatCard(e.id) {
        CardTitle(e.title.ifEmpty { "Claude wants to use $name" })
        if (e.description.isNotEmpty()) CardWords(e.description)
        if (e.decisionReason.isNotEmpty()) CardWords(stripAnsi(e.decisionReason))
        CardPre(permissionInput(e))
        if (e.escalated) {
            val manager = (e.raw["routedTo"] as? JsonPrimitive)?.contentOrNull == "manager"
            CardWords(
                if (manager) "Sent to whoever decides for this factory: its Gatekeeper first when it has one, else the manager of their department or the Director. You will see the answer here."
                else "Sent to the project owner. You will see the answer here.",
            )
            // The collaborator can take it back (POST /api/collab/cancel, as the web): withdrawing is not denying,
            // Claude is told they took it back. The button stays off once pressed, on again if the call fails.
            if (!manager) CardButtons { CarryOnWithout(e) }
            return@ChatCard
        }
        CardButtons {
            DsButton("Allow", { actions.allow(e, false) }, variant = DsButtonVariant.Primary, small = true, enabled = !busy)
            if (!e.suppressAlwaysAllow && e.hasSuggestions) DsButton("Allow always", { actions.allow(e, true) }, small = true, enabled = !busy)
            DsButton("Deny", { actions.deny(e) }, variant = DsButtonVariant.Danger, small = true, enabled = !busy)
        }
    }
}

/** "Carry on without this", on an escalated ask: takes the request back from the owner. */
@Composable
private fun CarryOnWithout(e: ChatEntry) {
    val api = mv.obitech.crundi.ui.shell.LocalAppServices.current.api
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var sent by remember(e.id) { mutableStateOf(false) }
    val id = (e.raw["approvalId"] as? JsonPrimitive)?.contentOrNull.orEmpty()
    DsButton("Carry on without this", {
        sent = true
        scope.launch { if (runCatching { api.collaborators.cancelApproval(id) }.isFailure) sent = false }
    }, small = true, enabled = !sent && id.isNotEmpty())
}

// ─── Question ───

/** What the person has picked on a question card, per question. */
class QuestionPicks {
    val chosen = mutableStateMapOf<Int, List<String>>()
    val other = mutableStateMapOf<Int, String>()
    // A note for Claude, one per question (the tool's annotations[question].notes),
    // and the choice it is shown under, as on the web.
    val note = mutableStateMapOf<Int, String>()
    val noteOpt = mutableStateMapOf<Int, String>()
    fun answer(q: Int): String = other[q]?.takeIf { it.isNotBlank() }?.trim() ?: chosen[q].orEmpty().joinToString(", ")
    fun noteFor(q: Int): String = note[q].orEmpty().trim()

    /** As kept in ChatDrafts, one per question. */
    fun saved(count: Int): List<ChatDrafts.Pick> = (0 until count).map { q ->
        ChatDrafts.Pick(chosen[q].orEmpty(), other[q].orEmpty(), note[q].orEmpty(), noteOpt[q].orEmpty())
    }

    /** Back to what was kept, as the web's restoreAnswer does. */
    fun restore(saved: List<ChatDrafts.Pick>?, count: Int) {
        saved?.forEachIndexed { q, p ->
            if (q >= count) return@forEachIndexed
            if (p.chosen.isNotEmpty()) chosen[q] = p.chosen else chosen.remove(q)
            if (p.other.isNotEmpty()) other[q] = p.other else other.remove(q)
            if (p.note.isNotEmpty()) note[q] = p.note else note.remove(q)
            if (p.noteOpt.isNotEmpty()) noteOpt[q] = p.noteOpt else noteOpt.remove(q)
        }
    }

    /** A note follows the selection: it moves to the newly picked choice, or goes out of sight. */
    fun followSelection(q: Int) {
        val at = noteOpt[q] ?: return
        val cur = chosen[q].orEmpty()
        if (at !in cur) { val to = cur.lastOrNull(); if (to == null) noteOpt.remove(q) else noteOpt[q] = to }
    }

    /** Picks option [label] of question [q] (a single choice replaces, a multiple one toggles); "Something else" gives way. */
    fun pick(q: Int, label: String, multi: Boolean) {
        val cur = chosen[q].orEmpty()
        chosen[q] = if (multi) (if (label in cur) cur - label else cur + label) else listOf(label)
        other.remove(q)
        followSelection(q)
    }

    /** The note button: picks [label] if it is not picked (never sending), and opens the note under it. */
    fun openNote(q: Int, label: String, multi: Boolean) {
        if (label !in chosen[q].orEmpty()) {
            chosen[q] = if (multi) chosen[q].orEmpty() + label else listOf(label)
            other.remove(q)
        }
        noteOpt[q] = label
    }

    /** A pick of question [q] waits to be sent: several choices, a note, or words of one's own. */
    fun waiting(q: Int, multi: Boolean): Boolean =
        other[q]?.isNotBlank() == true || (chosen[q].orEmpty().isNotEmpty() && (multi || noteOpt[q] != null))
}

/** The answered card's line for each question: the question, its answer and its note, from the tool's answered input. */
internal data class AnsweredLine(val question: String, val answer: String, val note: String)

internal fun answeredLines(e: ChatEntry): List<AnsweredLine> {
    val answered = (e.answeredInput?.get("answers") as? JsonObject).orEmpty()
    val ann = (e.answeredInput?.get("annotations") as? JsonObject).orEmpty()
    fun noteOf(q: String) = ((ann[q] as? JsonObject)?.get("notes") as? JsonPrimitive)?.contentOrNull.orEmpty()
    fun text(v: kotlinx.serialization.json.JsonElement?) = (v as? JsonPrimitive)?.contentOrNull ?: (v as? JsonArray)?.joinToString(", ") { (it as? JsonPrimitive)?.contentOrNull ?: it.toString() } ?: v?.toString().orEmpty()
    if (e.status == "denied") return listOf(AnsweredLine(e.questions.firstOrNull()?.question.orEmpty(), "Skipped", ""))
    if (e.questions.isEmpty()) return answered.map { (k, v) -> AnsweredLine(k, text(v), noteOf(k)) }
    return e.questions.map { q -> AnsweredLine(q.question, answered[q.question]?.let(::text) ?: "Answered", noteOf(q.question)) }
}

/**
 * AskUserQuestion (build spec 3, 3.2.4; the design system's Question card):
 * the question as the card's title, the options as rows the whole of which
 * is the target, a note with a choice, "Something else", Skip. A single
 * choice sends at once (or moves to the next question); several choices, a
 * note or words of one's own wait for Send. Keys 1 to 9 pick and Esc skips
 * while the card has the focus and no field in it does. Answered, it is one
 * line per question.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun QuestionCard(
    e: ChatEntry, actions: EntryActions, busy: Boolean = false,
    picks: QuestionPicks = remember(e.id) { QuestionPicks().apply { restore(actions.savedAnswer(e), e.questions.size) } },
) {
    val questions = e.questions
    val orphaned = e.status == "unanswered" || e.status == "cancelled"
    // Half-made answers survive leaving the chat, as the draft does (the web's
    // ANS_KEY): kept on every change after the card is drawn, until it is submitted.
    val keep by rememberUpdatedState(actions)
    if (e.status == "pending" || orphaned) LaunchedEffect(e.id) {
        snapshotFlow { picks.saved(questions.size) }.drop(1).collect { keep.keepAnswer(e, it) }
    }
    if (e.status != "pending" && !orphaned) { AnsweredQuestion(e); return }
    if (questions.isEmpty()) return
    var at by remember(e.id) { mutableIntStateOf(0) }
    val qi = at.coerceIn(0, questions.size - 1)
    val q = questions[qi]
    var inField by remember(e.id) { mutableStateOf(false) }
    val send = {
        if (qi < questions.size - 1) at = qi + 1
        else actions.answer(
            e, questions.mapIndexed { i, x -> x.question to picks.answer(i) }.toMap(),
            questions.mapIndexedNotNull { i, x -> picks.noteFor(i).takeIf { it.isNotEmpty() }?.let { x.question to it } }.toMap(),
        )
    }
    val choose = { label: String ->
        picks.pick(qi, label, q.multiSelect)
        // One choice and no note open: that is the answer, it goes (or the next question comes).
        if (!q.multiSelect && picks.noteOpt[qi] == null) send()
    }
    val skip = { if (!orphaned) actions.dismissQuestion(e) }
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    val phone = LocalConfiguration.current.screenWidthDp < DsDimens.PhoneMaxWidth.value + 1
    DsTheme {
        Column(
            Modifier.fillMaxWidth()
                .testTag("question-card")
                .background(DsColors.Bg2, DsChatCards.ShapeQ)
                .border(DsDimens.Hairline, chatCardBorder(e.id), DsChatCards.ShapeQ)
                .dsFocusRing(focused, DsChatCards.ShapeQ)
                .onPreviewKeyEvent { k ->
                    if (busy || inField || k.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                    val n = when (k.key) {
                        Key.One -> 1; Key.Two -> 2; Key.Three -> 3; Key.Four -> 4; Key.Five -> 5
                        Key.Six -> 6; Key.Seven -> 7; Key.Eight -> 8; Key.Nine -> 9; else -> 0
                    }
                    when {
                        n in 1..q.options.size -> { choose(q.options[n - 1].label); true }
                        k.key == Key.Escape && !orphaned -> { skip(); true }
                        else -> false
                    }
                }
                .focusable(interactionSource = src)
                .padding(DsDimens.Hairline + DsChatCards.QPad),
        ) {
            if (orphaned) Text(
                "This question outlived the session that asked it. Answering sends your choice as a message.",
                style = DsType.Desc, modifier = Modifier.padding(bottom = DsChatCards.QTitleGap),
            )
            // The web's cc-q__meta: Back (past the first question), "1 of 3" (figures mono), the question's header word (Geist), 12 --t3.
            if (questions.size > 1 || q.header.isNotEmpty()) Row(
                Modifier.fillMaxWidth().heightIn(min = DsChatCards.QMetaMinH).padding(bottom = DsDimens.S2).testTag("question-meta"),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                if (qi > 0) DsButton("Back", { at = qi - 1 }, variant = DsButtonVariant.Ghost, small = true, icon = "chevron-left", enabled = !busy, modifier = Modifier.bleedStart(DsDimens.S2))
                if (questions.size > 1) Text("${qi + 1} of ${questions.size}", style = DsChatCards.QCount, maxLines = 1)
                if (q.header.isNotEmpty()) Text(q.header, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            }
            Text(
                q.question, style = if (phone) DsChatCards.QTitlePhone else DsChatCards.QTitle,
                modifier = Modifier.padding(bottom = DsChatCards.QTitleGap).semantics { heading() },
            )
            q.options.forEachIndexed { oi, o ->
                val sel = o.label in picks.chosen[qi].orEmpty()
                val prevSel = oi > 0 && q.options[oi - 1].label in picks.chosen[qi].orEmpty()
                // The hairline between rows; none against a picked row, whose --bg3 is its own edge.
                if (oi > 0) Box(Modifier.bleed(DsChatCards.QOptPadH).fillMaxWidth().height1().background(if (sel || prevSel) Color.Transparent else DsColors.Line))
                OptionRow(
                    key = oi + 1, label = o.label, description = o.description, picked = sel, multi = q.multiSelect, sending = busy && sel,
                    noteOpen = picks.noteOpt[qi] == o.label, note = picks.note[qi].orEmpty(), enabled = !busy,
                    onPick = { choose(o.label) },
                    onNote = { picks.openNote(qi, o.label, q.multiSelect) },
                    onNoteChange = { picks.note[qi] = it },
                    onNoteRemove = { picks.note.remove(qi); picks.noteOpt.remove(qi) },
                    onFieldFocus = { inField = it },
                )
            }
            Box(Modifier.bleed(DsChatCards.QOptPadH).fillMaxWidth().height1().background(DsColors.Line))
            // The last row: a pencil keycap and "Something else" (its Send answers in those words), then Skip, and Send while a pick waits.
            Row(
                Modifier.fillMaxWidth().heightIn(min = DsChatCards.QOptMinH).padding(top = DsChatCards.QOptPadV),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsChatCards.QKeyGap),
            ) {
                Keycap(picked = false) { DsIcon("pencil", size = DsChatCards.QKeyIcon, tint = DsColors.T2) }
                val other = picks.other[qi].orEmpty()
                BasicTextField(
                    other, { picks.other[qi] = it; if (it.isNotEmpty()) { picks.chosen.remove(qi); picks.noteOpt.remove(qi) } },
                    enabled = !busy, singleLine = true, textStyle = DsChatCards.QElse, cursorBrush = SolidColor(DsColors.T1),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = { if (other.isNotBlank()) send() }),
                    modifier = Modifier.weight(1f).onFocusChanged { inField = it.isFocused }.semantics { contentDescription = "Something else" },
                    decorationBox = { inner ->
                        Box(contentAlignment = Alignment.CenterStart) {
                            if (other.isEmpty()) Text("Something else", style = DsChatCards.QElse.copy(color = DsColors.T3), maxLines = 1)
                            inner()
                        }
                    },
                )
                Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalAlignment = Alignment.CenterVertically) {
                    if (!orphaned) DsButton("Skip", skip, variant = DsButtonVariant.Ghost, small = true, enabled = !busy)
                    // Send, as the web's: it answers this question and moves to the next, or sends the answers after the last.
                    if (picks.waiting(qi, q.multiSelect)) DsButton("Send", send, variant = DsButtonVariant.Primary, small = true, enabled = !busy)
                }
            }
        }
    }
}

/** Pulls [x] into the space before it (the web's margin-left: -8px on Back), so its words line up with the card's. */
private fun Modifier.bleedStart(x: androidx.compose.ui.unit.Dp) = layout { m, c ->
    val p = m.measure(c)
    val px = x.roundToPx()
    layout((p.width - px).coerceAtLeast(0), p.height) { p.place(-px, 0) }
}

private fun Modifier.height1() = this.then(Modifier.heightIn(min = DsDimens.Hairline, max = DsDimens.Hairline))

/** The question card's keycap: 32 square, radius 8, --bg3 (--bg2 on a picked row), its number or icon inside. */
@Composable
private fun Keycap(picked: Boolean, content: @Composable () -> Unit) {
    Box(
        Modifier.size(DsChatCards.QKey).background(if (picked) DsColors.Bg2 else DsColors.Bg3, DsChatCards.ShapeQKey),
        contentAlignment = Alignment.Center,
    ) { content() }
}

/** One option of a question: the keycap, the label over its description, the note button, and the note when it is open. */
@Composable
private fun OptionRow(
    key: Int, label: String, description: String, picked: Boolean, multi: Boolean, sending: Boolean,
    noteOpen: Boolean, note: String, enabled: Boolean,
    onPick: () -> Unit, onNote: () -> Unit, onNoteChange: (String) -> Unit, onNoteRemove: () -> Unit, onFieldFocus: (Boolean) -> Unit,
) {
    Column(
        Modifier.bleed(DsChatCards.QOptPadH).fillMaxWidth()
            .background(if (picked) DsColors.Selected else Color.Transparent, DsChatCards.ShapeQOpt),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Row(
                Modifier.weight(1f).heightIn(min = DsChatCards.QOptMinH)
                    .clickable(enabled = enabled, role = if (multi) Role.Checkbox else Role.Button, onClick = onPick)
                    .semantics { selected = picked }
                    .padding(start = DsChatCards.QOptPadH, top = DsChatCards.QOptPadV, bottom = DsChatCards.QOptPadV),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsChatCards.QKeyGap),
            ) {
                Keycap(picked) {
                    when {
                        // Picked and on its way, or a ticked box of several: a check where the number was.
                        sending || (multi && picked) -> DsIcon("check", size = DsChatCards.QKeyIcon, tint = DsColors.T1)
                        // Several allowed: the keycap is a box to tick, with its number under the tick's place.
                        multi -> DsIcon("square", size = DsChatCards.QKeyIcon, tint = DsColors.T3)
                        else -> Text("$key", style = DsChatCards.QKeyText)
                    }
                }
                Column(Modifier.weight(1f)) {
                    Text(label, style = DsChatCards.QLabel)
                    if (description.isNotEmpty()) Text(description, style = DsChatCards.QDesc)
                }
            }
            DsIconButton("pencil", "Add a note to this choice", onNote, row = true, on = noteOpen, enabled = enabled, modifier = Modifier.padding(horizontal = DsDimens.S1))
        }
        if (noteOpen) {
            val focus = remember { FocusRequester() }
            // Opened by the note button: the cursor goes straight into it.
            LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
            Box(Modifier.padding(start = DsChatCards.QOptPadH + DsChatCards.QNoteStart, end = DsChatCards.QOptPadH, top = DsChatCards.QNoteTop, bottom = DsChatCards.QNoteBottom)) {
                DsTextField(
                    note, onNoteChange, placeholder = "Note for Claude about this choice", enabled = enabled,
                    modifier = Modifier.fillMaxWidth().focusRequester(focus).onFocusChanged { onFieldFocus(it.isFocused) },
                    trailing = { DsIconButton("x", "Remove the note", onNoteRemove, row = true) },
                )
            }
        }
    }
}

/** The answered question: one line each, the question --t2, the answer --t1 (never the one that gives way), the note --t2, " by Cru" --t3. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AnsweredQuestion(e: ChatEntry) {
    // Plain lines, no frame (the web's cc-qa-list): 2 apart.
    DsTheme { Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsChatCards.QAnsweredLineGap)) {
        val cru = byCru(e)
        // Each part wraps to the next line when it has no room, as the web's cc-qa (flex-wrap, 8 apart).
        for (l in answeredLines(e)) FlowRow(
            Modifier.fillMaxWidth().testTag("question-answered"),
            horizontalArrangement = Arrangement.spacedBy(DsChatCards.QAnsweredGap),
        ) {
            if (l.question.isNotEmpty()) Text(l.question, style = DsType.Desc)
            Text(l.answer, style = DsType.Desc.copy(color = DsColors.T1))
            if (l.note.isNotEmpty()) Text("Note: ${l.note}", style = DsType.Desc)
            if (cru) Text("by Cru", style = DsType.Desc.copy(color = DsColors.T3))
        }
    } }
}

// ─── A factory's result ───

private fun JsonObject.str(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull ?: ""
private fun JsonObject.num(k: String) = (this[k] as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() } ?: 0L
private fun JsonObject.dbl(k: String) = (this[k] as? JsonPrimitive)?.doubleOrNull ?: 0.0

/** "+18 −4" in --ok and --bad, a side that is 0 left out (diffCounts); a figure the server did not give is "?". */
private fun counts(added: String, removed: String) = run {
    val a = added.toIntOrNull()
    val r = removed.toIntOrNull()
    if (a != null && r != null) diffCounts(a, r) else buildAnnotatedString {
        withStyle(SpanStyle(color = DsColors.Ok)) { append("+$added") }
        append(" ")
        withStyle(SpanStyle(color = DsColors.Bad)) { append("−$removed") }
    }
}

/** A row that opens and closes what is under it: the chevron, then its words. */
@Composable
private fun Disclosure(open: Boolean, onToggle: () -> Unit, content: @Composable () -> Unit) {
    Row(
        Modifier.clickable(role = Role.Button, onClick = onToggle).padding(vertical = DsDimens.S05),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S15),
    ) {
        DsIcon(if (open) "chevron-down" else "chevron-right", size = DsDimens.IconRow, tint = DsColors.T2)
        content()
    }
}

/**
 * Posted into the Director's chat when a run finishes and patched as the
 * person decides: merge, request changes, keep, discard, undo (build spec 3, 3.2.3).
 */
@Composable
fun FactoryResultCard(e: ChatEntry, actions: EntryActions, busy: Boolean = false, diff: String? = null, startOpen: Boolean = false) {
    val r = e.raw
    val d = r["diff"] as? JsonObject ?: JsonObject(emptyMap())
    val files = (d["files"] as? JsonArray)?.mapNotNull { it as? JsonObject }.orEmpty()
    val count = d.num("count").toInt()
    val parent = r.str("parentBranch").ifEmpty { "the parent branch" }
    val branch = r.str("branch")
    val state = r.str("state")
    var showFiles by remember(e.id) { mutableStateOf(startOpen) }
    var asking by remember(e.id) { mutableStateOf(false) }
    var note by remember(e.id) { mutableStateOf("") }
    var armed by remember(e.id) { mutableStateOf(false) }
    // "Sure? Discard" waits 3 s for its second press, then is Discard again.
    if (armed) LaunchedEffect(e.id) { delay(DISCARD_ARMED_MS); armed = false }
    ChatCard(e.id) {
        CardTitle("Factory result" + r.str("factory").takeIf { it.isNotEmpty() }?.let { " · $it" }.orEmpty())
        if (r.str("summary").isNotEmpty()) MarkdownText(r.str("summary"), look = DsTextLook.chat(dsPhone()))
        Disclosure(showFiles, { showFiles = !showFiles }) {
            Text(buildAnnotatedString {
                append(counts("${d.num("added")}", "${d.num("removed")}"))
                withStyle(SpanStyle(color = DsColors.T2)) { append(" in $count file" + if (count == 1) "" else "s") }
                if (branch.isNotEmpty()) withStyle(SpanStyle(color = DsColors.T3)) { append(" on $branch") }
            }, style = DsType.Desc)
        }
        if (showFiles) Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
            for (f in files) Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                Text(f.str("file"), style = DsChatCards.Code.copy(color = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text(counts(f.str("added").ifEmpty { "?" }, f.str("removed").ifEmpty { "?" }), style = DsChatCards.Code)
            }
            if (count > files.size) Text("and ${count - files.size} more", style = DsType.Desc)
            if (state in setOf("ask", "conflict", "changes")) {
                if (diff == null) DsButton("Show the full diff", { actions.factoryDiff(e) }, small = true, modifier = Modifier.padding(top = DsDimens.S1))
                else DiffLines(diff, Modifier.padding(top = DsDimens.S1))
            }
        }
        val commit = r.str("commit").take(7)
        val auto = (r["auto"] as? JsonPrimitive)?.booleanOrNull == true
        val msg = when (state) {
            "merged" -> (if (auto) "Merged automatically" else "Merged") + " into $parent as one commit" + (if (commit.isNotEmpty()) " $commit" else "") + "."
            "undone" -> "Undone. $parent is back where it was; the work is kept on $branch."
            "kept" -> "Kept on the branch $branch. Nothing was merged."
            "discarded" -> "Discarded. The worktree and branch are gone."
            "conflict" -> "Merging into $parent conflicts. The Director is bringing $parent in and resolving it, then it will finish again."
            "changes" -> "Changes requested. The team is working on them; this card updates when the Director finishes again."
            "ask" -> if (count == 0) "The team made no changes, so there is nothing to merge. Ask for changes, or close the run." else "Look it over, then choose what happens to it."
            else -> ""
        }
        if (msg.isNotEmpty()) CardWords(msg)
        (r["usage"] as? JsonObject)?.let { u ->
            if (u.num("turns") > 0 || u.dbl("costUsd") > 0) {
                val mins = (u.num("activeMs") / 60000).toInt()
                val bits = listOfNotNull(
                    if (u.dbl("costUsd") > 0) "$" + "%.2f".format(u.dbl("costUsd")) else null,
                    "${u.num("turns")} turns", "${u.num("handoffs")} handoffs", "${u.num("chats")} chats",
                    if (mins > 0) (if (mins >= 60) "${mins / 60}h ${mins % 60}m" else "${mins}m") + " active" else null,
                )
                Text(bits.joinToString(" · "), style = DsType.Meta)
            }
        }
        val followUps = (r["followUps"] as? JsonArray)?.mapNotNull { it as? JsonObject }.orEmpty()
        if (followUps.isNotEmpty()) {
            var open by remember(e.id) { mutableStateOf(false) }
            Disclosure(open, { open = !open }) {
                Text("${followUps.size} follow-up" + (if (followUps.size == 1) "" else "s") + " from review", style = DsType.Desc)
            }
            if (open) for (f in followUps) Text(buildAnnotatedString {
                withStyle(SpanStyle(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium)) { append(f.str("id") + " ") }
                if ((f["blocking"] as? JsonPrimitive)?.booleanOrNull == true) withStyle(SpanStyle(color = DsColors.Bad)) { append("blocking ") }
                append(f.str("text"))
                if (f.str("where").isNotEmpty()) withStyle(SpanStyle(color = DsColors.T3)) { append(" (" + f.str("where") + ")") }
            }, style = DsType.Desc.copy(color = DsColors.T1))
        }
        if (r.str("error").isNotEmpty()) Text(r.str("error"), style = DsType.Desc.copy(color = DsColors.Bad))
        when (state) {
            "ask" -> {
                val empty = count == 0
                CardButtons {
                    if (!empty) DsButton("Merge into $parent", { actions.factory(e, "merge") }, variant = DsButtonVariant.Primary, small = true, enabled = !busy)
                    DsButton("Request changes", { asking = !asking }, variant = if (empty) DsButtonVariant.Primary else DsButtonVariant.Default, small = true, enabled = !busy)
                    if (!empty) DsButton("Keep branch", { actions.factory(e, "keep") }, small = true, enabled = !busy)
                    DsButton(
                        if (empty) "Close the run" else if (armed) "Sure? Discard" else "Discard",
                        { if (empty || armed) { armed = false; actions.factory(e, "discard") } else armed = true },
                        variant = DsButtonVariant.Danger, small = true, enabled = !busy,
                    )
                }
                if (asking) Column(verticalArrangement = Arrangement.spacedBy(DsChatCards.Gap)) {
                    DsTextField(note, { note = it }, placeholder = "What should change?", modifier = Modifier.fillMaxWidth())
                    DsButton("Send to the Director", { if (note.isNotBlank()) actions.factory(e, "changes", note.trim()) }, variant = DsButtonVariant.Primary, small = true, enabled = !busy && note.isNotBlank())
                }
            }
            "merged" -> DsButton("Undo", { actions.factory(e, "undo") }, small = true, enabled = !busy)
        }
    }
}

/** How long "Sure? Discard" waits for its second press. */
internal const val DISCARD_ARMED_MS = 3000L

/** One line of a unified diff as the chat draws it (D22): its kind by its first mark. */
internal enum class DiffMark { Head, Hunk, Added, Removed, Same }

internal fun diffMark(l: String): DiffMark = when {
    l.startsWith("+++") || l.startsWith("---") || l.startsWith("diff ") || l.startsWith("index ") -> DiffMark.Head
    l.startsWith("@@") -> DiffMark.Hunk
    l.startsWith("+") -> DiffMark.Added
    l.startsWith("-") -> DiffMark.Removed
    else -> DiffMark.Same
}

/**
 * A unified diff in D22's lines: --bg0, radius 10, a hairline, mono 12;
 * added lines on --ok 8% in --ok, removed on --bad 8% in --bad, the
 * +/− in a 12 gutter, context --t2, file and hunk heads --t3. Over 400 lines
 * "Show all 1,204 lines".
 */
@Composable
private fun DiffLines(diff: String, modifier: Modifier = Modifier) {
    val all = remember(diff) { diff.ifEmpty { "(no changes)" }.replace("\r\n", "\n").lines().let { if (it.size > 1 && it.last().isEmpty()) it.dropLast(1) else it } }
    var everything by remember(diff) { mutableStateOf(false) }
    val shown = if (everything) all else all.take(DsChatCards.DiffMaxLines)
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(10.dp)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        SelectionContainer {
            // The lines' colour runs the box's whole width, and further with a line wider than it.
            androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth()) {
            val boxWidth = maxWidth
            Box(
                Modifier.fillMaxWidth().background(DsColors.Bg0, shape).border(DsDimens.Hairline, DsColors.Line, shape)
                    .heightIn(max = DsChatCards.DiffMaxH).ownScrollBox().verticalScroll(rememberScrollState()).horizontalScroll(rememberScrollState())
                    .padding(vertical = DsDimens.S1),
            ) {
                Column(Modifier.width(IntrinsicSize.Max).widthIn(min = boxWidth)) {
                    for (l in shown) {
                        val m = diffMark(l)
                        val (bg, fg) = when (m) {
                            DiffMark.Added -> DsChatCards.DiffAddBg to DsColors.Ok
                            DiffMark.Removed -> DsChatCards.DiffDelBg to DsColors.Bad
                            DiffMark.Head, DiffMark.Hunk -> Color.Transparent to DsColors.T3
                            DiffMark.Same -> Color.Transparent to DsColors.T2
                        }
                        val gutter = when (m) { DiffMark.Added -> "+"; DiffMark.Removed -> "−"; else -> "" }
                        val text = if (m == DiffMark.Added || m == DiffMark.Removed || (m == DiffMark.Same && l.startsWith(" "))) l.drop(1) else l
                        Row(Modifier.fillMaxWidth().background(bg).padding(end = DsDimens.S2)) {
                            Text(gutter, style = DsChatCards.Code.copy(color = fg), modifier = Modifier.width(DsChatCards.DiffGutter + DsDimens.S2).padding(start = DsDimens.S2))
                            Text(text, style = DsChatCards.Code.copy(color = fg), softWrap = false)
                        }
                    }
                }
            }
            }
        }
        if (!everything && all.size > DsChatCards.DiffMaxLines) DsButton("Show all " + "%,d".format(all.size) + " lines", { everything = true }, variant = DsButtonVariant.Ghost, small = true)
    }
}
