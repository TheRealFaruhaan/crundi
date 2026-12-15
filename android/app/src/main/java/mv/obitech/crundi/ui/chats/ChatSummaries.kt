package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import mv.obitech.crundi.api.model.ChatAgent
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatRecap
import mv.obitech.crundi.api.model.SlashCommand
import mv.obitech.crundi.ui.components.MarkdownText
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsComposerField
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.DsWindowLayer
import mv.obitech.crundi.ui.icons.CrundiIcon
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.Dimens
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

// Claude Code's own summaries in a chat (the server's claude-ui.js): a recap
// of where the chat stands, side questions, and one-line labels for batches
// of tool calls. Field-only parts (a batch's label, an agent's progress line)
// need no capability; the recap and the side question each have one, and an
// older server has neither.

/** The recap card (capability "chat-recap"). */
object ChatRecaps {
    /** The handshake's name for it (src/client-version.js CAPABILITIES). */
    const val CAPABILITY = "chat-recap"
    fun supported(capabilities: Set<String>): Boolean = CAPABILITY in capabilities

    /**
     * The recap to show, or null: none on a server without it, and not one
     * the person has just closed or sent a message over ([retired], its
     * [ChatRecap.key]); the server's recap:null follows a moment later.
     */
    fun shown(recap: ChatRecap?, supported: Boolean, retired: String?): ChatRecap? =
        recap?.takeIf { supported && it.text.isNotBlank() && it.key != retired }
}

/**
 * Side questions (capability "chat-aside"): answered from the conversation
 * so far without adding anything to it, and even while Claude is busy.
 * Claude Code's own convention for one is a message starting "/btw ".
 */
object ChatAside {
    const val CAPABILITY = "chat-aside"
    fun supported(capabilities: Set<String>): Boolean = CAPABILITY in capabilities

    private val BTW = Regex("^/btw(?:\\s+([\\s\\S]*))?$", RegexOption.IGNORE_CASE)

    /**
     * What the composer does with [text]: null sends it as a message (an
     * older server has no side questions, so "/btw" goes to Claude as typed);
     * otherwise it is asked on the side, and that is the question. An empty
     * question ("/btw" alone) opens the sheet to write one.
     */
    fun question(text: String, supported: Boolean): String? {
        if (!supported) return null
        val m = BTW.matchEntire(text.trim()) ?: return null
        return m.groupValues[1].trim()
    }

    /** The slash list's entry for it, so it can be found by typing "/". */
    val COMMAND = SlashCommand("btw", "Ask on the side, without adding it to the chat", "<question>")

    /** The chat's slash commands, with /btw added when the server answers side questions. */
    fun commands(list: List<SlashCommand>, supported: Boolean): List<SlashCommand> =
        if (!supported || list.any { it.name.equals("btw", true) }) list else list + COMMAND

    const val NOT_ADDED = "Not added to the conversation"
    const val ASKING = "Asking\u2026 this can take a few seconds"
}

/**
 * "Ask on the side" asked for from outside the chat: a workbench pane's
 * menu, where the chat's own header is not drawn. The chat with that id
 * opens its side-question sheet (as [ChatSecretsBus] does for secrets).
 */
object ChatAsideBus {
    private val flow = MutableSharedFlow<String>(extraBufferCapacity = 8)
    val opens: SharedFlow<String> get() = flow
    fun open(chatId: String) { flow.tryEmit(chatId) }
}

/** One row of the conversation: an entry as it is, or a batch of tool calls folded under its label. */
sealed interface ChatRow {
    val key: String
    data class One(val entry: ChatEntry) : ChatRow {
        override val key get() = entry.id.ifEmpty { entry.seq.toString() }
    }
    /** Consecutive tool entries of one batch ([group]), labelled [summary]. */
    data class Batch(val group: String, val summary: String, val entries: List<ChatEntry>) : ChatRow {
        /** Also the key it is opened by (in ChatUi.open): a batch split by a card between its calls opens each part alone. */
        override val key get() = "g:" + entries.first().id
        val running get() = entries.any { it.status == "running" }
        val failed get() = entries.any { it.isError }
    }
}

/**
 * The entries as rows: consecutive tool entries of the same batch (the same
 * `group`, with its label) become one [ChatRow.Batch]; everything else, and a
 * tool entry with no batch yet, stays a row of its own, drawn as before.
 *
 * A subagent's row (a tool entry with an agent record in [agents] that is
 * not a background "task") is never folded away, as on the web: it is the
 * way into the agent's transcript. It stays a row of its own where it is,
 * and the rest of its batch folds around it, under one label. A batch that
 * is nothing but subagents has no label row at all.
 */
fun foldToolBatches(entries: List<ChatEntry>, agents: Map<String, ChatAgent> = emptyMap()): List<ChatRow> {
    fun subagent(e: ChatEntry) = e.kind == "tool" && agents[e.toolUseId]?.let { it.kind != "task" } == true
    val rows = ArrayList<ChatRow>(entries.size)
    // The open batch: its index in [rows], while only its own subagent rows have come after it.
    var open = -1
    for (e in entries) {
        val batched = e.kind == "tool" && e.group.isNotEmpty() && e.groupSummary.isNotEmpty()
        val last = (rows.getOrNull(open) as? ChatRow.Batch)?.takeIf { batched && it.group == e.group }
        when {
            batched && subagent(e) -> { rows.add(ChatRow.One(e)); if (last == null) open = -1 }
            last != null -> rows[open] = last.copy(summary = e.groupSummary, entries = last.entries + e)
            batched -> { rows.add(ChatRow.Batch(e.group, e.groupSummary, listOf(e))); open = rows.size - 1 }
            else -> { rows.add(ChatRow.One(e)); open = -1 }
        }
    }
    return rows
}

/**
 * A batch of tool calls as one row: its label and how many calls, folded;
 * a tap shows each call's own row under it. What Claude showed (show_image
 * and the like) stays in sight while folded.
 */
@Composable
fun ToolBatchRow(b: ChatRow.Batch, chatId: String, open: Set<String>, actions: EntryActions, agents: Map<String, ChatAgent> = emptyMap(), busy: Set<String> = emptySet()) {
    val isOpen = b.key in open
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            Modifier.fillMaxWidth().clip(Dimens.ShapeSm).background(CrundiColors.BgSecondary).border(Dimens.Hairline, CrundiColors.BorderSubtle, Dimens.ShapeSm)
                .clickable(onClickLabel = if (isOpen) "Fold the calls" else "Show each call") { actions.toggle(b.key) }
                .padding(horizontal = 9.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp),
        ) {
            Box(Modifier.size(10.dp), contentAlignment = Alignment.Center) {
                when {
                    b.running -> Spinner(9.dp)
                    b.failed -> Dot(CrundiColors.Red)
                    else -> Dot(CrundiColors.Green)
                }
            }
            // The label gives way to the count, which is always seen.
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(b.summary, style = ChatType.Small.copy(color = CrundiColors.TextPrimary), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                Text("· ${b.entries.size}", style = CrundiType.Code.copy(fontSize = 11.5.sp, color = CrundiColors.TextMuted), maxLines = 1)
            }
            CrundiIcon(if (isOpen) "chevron-down" else "chevron-right", size = 12.dp, tint = CrundiColors.TextMuted)
        }
        if (isOpen) Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
            // A rule down the left says these calls belong to the row above.
            Box(Modifier.padding(start = 4.dp, end = 8.dp).width(2.dp).fillMaxHeight().background(CrundiColors.BorderSubtle))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                for (e in b.entries) key(e.id) { ChatEntryView(e, chatId, open, actions, agents, busy) }
            }
        } else for (e in b.entries) {
            val media = if (e.status == "done") e.media(chatId) else emptyList()
            if (media.isNotEmpty()) MediaGroup(media, actions)
        }
    }
}

/**
 * The recap card above the composer: where the chat stands, for someone
 * coming back to it. In the suggestion bubble's family (BgSecondary, a
 * small caption), but full width, as it is about the whole chat.
 */
@Composable
fun RecapCard(recap: ChatRecap, onDismiss: () -> Unit, modifier: Modifier = Modifier) {
    val shape = RoundedCornerShape(10.dp)
    Row(
        modifier.fillMaxWidth().clip(shape).background(CrundiColors.BgSecondary)
            .border(Dimens.Hairline, CrundiColors.Accent.copy(alpha = 0.45f), shape)
            .padding(start = 11.dp, top = 7.dp, bottom = 8.dp, end = 4.dp),
        verticalAlignment = Alignment.Top,
    ) {
        CrundiIcon("clock", size = 13.dp, tint = CrundiColors.AccentHover, modifier = Modifier.padding(top = 2.dp, end = 8.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(recap.caption, style = ChatType.Small.copy(fontSize = 10.5.sp, color = CrundiColors.TextMuted, fontWeight = FontWeight.SemiBold))
            // A recap is a sentence or two; a long one scrolls rather than pushing the box off screen.
            Text(recap.text, style = ChatType.Small.copy(color = CrundiColors.TextPrimary), modifier = Modifier.heightIn(max = 120.dp).verticalScroll(rememberScrollState()))
        }
        Box(Modifier.padding(start = 4.dp).size(26.dp).clip(RoundedCornerShape(6.dp)).clickable(onClickLabel = "Close the recap", onClick = onDismiss), contentAlignment = Alignment.Center) {
            CrundiIcon("x", size = 12.dp, tint = CrundiColors.TextMuted)
        }
    }
}

/** The side question's sheet title, the same as the row that opens it on every client (F280). */
internal const val ASIDE_TITLE = "Ask on the side"
/** The question field's most, and the asked question's, as shares of the screen's height (the compact page's 30vh and 20vh). */
private const val ASIDE_FIELD_SHARE = 0.3f
private const val ASIDE_QUESTION_SHARE = 0.2f
/** The answer scrolls past 46% of the screen's height (the web's .shl-ask__a and .cp-aside-a, 46vh). */
private const val ASIDE_ANSWER_SHARE = 0.46f

/** What the side question's sheet says first. */
internal const val ASIDE_WHY = "Ask about this chat without adding to it. It is answered from the conversation so far, even while Claude is working."

/**
 * The side question's sheet: "Ask on the side", as the row that opens it (F280). First a box to write the
 * question (from the menu, or "/btw" alone), then a spinner while it is
 * answered, then the question and its answer, or why there is none. The
 * answer is kept only here, in memory.
 */
@Composable
fun AsideSheet(s: ChatSheet.Aside, actions: ChatActions, onDismiss: () -> Unit) {
    // The design system's sheet, as the web's and the compact page's (F296): at the foot over the scrim on a phone,
    // 520 wide and centred above the foot on a wider screen; it rides above the keyboard. It sits at the window
    // level, over the whole window, also when asked from a tablet's workbench pane (F324, as the web's).
    DsWindowLayer(onDismiss) {
        DsTheme {
            Box(Modifier.fillMaxSize().imePadding(), contentAlignment = Alignment.BottomCenter) {
                Box(
                    Modifier.fillMaxSize().background(DsColors.Scrim)
                        .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onDismiss)
                        .semantics { contentDescription = "Close"; role = Role.Button },
                )
                // On a wider window it stands above the foot, rounded all round with a --line-2 edge (the compact page's).
                // Wide is the window's width, never a pane's: the sheet is over the whole window.
                val wide = LocalConfiguration.current.screenWidthDp > DsDimens.PhoneMaxWidth.value
                val round = RoundedCornerShape(DsDimens.RSheet)
                Column(
                    Modifier.widthIn(max = DsDimens.AsideSheetMaxW).fillMaxWidth()
                        .then(if (wide) Modifier.padding(bottom = DsDimens.S4).clip(round).border(DsDimens.Hairline, DsColors.Line2, round) else Modifier)
                        .pointerInput(Unit) { detectTapGestures { } },
                ) {
                    // No grab on the floating card (the compact page hides .ds-sheet__grab wider than a phone).
                    DsSheetSurface(title = ASIDE_TITLE, grab = !wide) { AsideBody(s, actions, onDismiss) }
                }
            }
        }
    }
}

/** What the sheet holds: the question and Ask, then the question asked, the wait, the answer or why there is none. */
@Composable
private fun ColumnScope.AsideBody(s: ChatSheet.Aside, actions: ChatActions, onDismiss: () -> Unit) {
    val pad = Modifier.padding(horizontal = DsDimens.S3)
    if (!s.asked) {
        // The explanation in --t2 (F280).
        Text(ASIDE_WHY, style = DsType.Desc.copy(color = DsColors.T2), modifier = pad.padding(bottom = DsDimens.S2))
        // At least three S6 lines and at most 30% of the screen (the compact page's .ds-composer__text there).
        DsComposerField(
            s.question, { actions.sheet(s.copy(question = it.take(2000))) }, pad.fillMaxWidth(), placeholder = "Your question",
            minText = DsDimens.S6 * 3, maxShare = ASIDE_FIELD_SHARE,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Send),
            keyboardActions = KeyboardActions(onSend = { if (s.question.isNotBlank()) actions.askAside(s.question) }),
        )
        Row(Modifier.fillMaxWidth().padding(start = DsDimens.S3, top = DsDimens.S3, end = DsDimens.S3), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
            DsButton("Close", onDismiss, variant = DsButtonVariant.Ghost)
            DsButton("Ask", { actions.askAside(s.question) }, variant = DsButtonVariant.Primary, enabled = s.question.isNotBlank())
        }
        return
    }
    // The whole question, scrolling within a fifth of the screen (the compact page's .cp-aside-q, 20vh).
    val questionMax = (LocalConfiguration.current.screenHeightDp * ASIDE_QUESTION_SHARE).dp
    Box(
        pad.fillMaxWidth().drawBehind {
            val y = size.height - DsDimens.Hairline.toPx() / 2
            drawLine(DsColors.Line, Offset(0f, y), Offset(size.width, y), DsDimens.Hairline.toPx())
        }.padding(bottom = DsDimens.S2).heightIn(max = questionMax).verticalScroll(rememberScrollState()),
    ) { Text(s.question, style = DsType.Desc.copy(fontStyle = FontStyle.Italic)) }
    when {
        s.error != null -> Text(
            s.error, style = DsType.Desc.copy(color = DsColors.Bad),
            modifier = pad.padding(top = DsDimens.S2).fillMaxWidth().background(DsColors.BadDim, DsDimens.ShapeCtl).padding(DsDimens.S2),
        )
        s.answer == null -> Row(pad.padding(top = DsDimens.S2), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsSpinner()
            Text(ChatAside.ASKING, style = DsType.Meta)
        }
        else -> SelectionContainer {
            Column(pad.padding(top = DsDimens.S2).heightIn(max = (LocalConfiguration.current.screenHeightDp * ASIDE_ANSWER_SHARE).dp).verticalScroll(rememberScrollState())) {
                MarkdownText(s.answer, compact = true)
            }
        }
    }
    Row(Modifier.fillMaxWidth().padding(start = DsDimens.S3, top = DsDimens.S3, end = DsDimens.S3), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Text(ChatAside.NOT_ADDED, style = DsType.Meta, modifier = Modifier.weight(1f))
        if (s.error != null || s.answer != null) DsButton("Ask another", { actions.sheet(ChatSheet.Aside(question = if (s.error != null) s.question else "")) }, variant = DsButtonVariant.Ghost)
        DsButton("Close", onDismiss)
    }
}
