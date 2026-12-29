package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.ui.theme.DsTextLook
import mv.obitech.crundi.ui.components.ownScrollBox
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import kotlin.math.roundToInt
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Locale
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import mv.obitech.crundi.api.model.ChatAgent
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatMedia
import mv.obitech.crundi.ui.components.MarkdownText
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.theme.DsChatLog
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** The chat's older text sizes, still used in a few places, in the design system's colours (--t1, --t2). */
internal object ChatType {
    val Body = DsType.Body
    val Small = DsType.Meta.copy(lineHeight = 17.sp, color = DsColors.T2)
}

private val ansi = Regex("\u001b\\[[0-9;?]*[A-Za-z]")
internal fun stripAnsi(s: String) = ansi.replace(s, "")
internal fun truncate(s: String?, n: Int) = s.orEmpty().let { if (it.length > n) it.take(n) + "…" else it }

private fun JsonObject.s(k: String): String = (this[k] as? JsonPrimitive)?.contentOrNull ?: ""

private fun shortPath(p: String): String {
    if (p.isEmpty()) return ""
    val parts = p.split('/').filter { it.isNotEmpty() }
    return if (parts.size <= 3) p else "…/" + parts.takeLast(3).joinToString("/")
}

/** The tool row's argument, as the desktop's toolSummary. */
fun toolSummary(name: String, input: JsonObject): String = when (name) {
    "Read", "Write", "Edit", "MultiEdit" -> shortPath(input.s("file_path"))
    "NotebookEdit" -> shortPath(input.s("notebook_path"))
    "Bash" -> truncate(input.s("command"), 140)
    "Glob" -> input.s("pattern") + (input.s("path").takeIf { it.isNotEmpty() }?.let { " in " + shortPath(it) } ?: "")
    "Grep" -> input.s("pattern") + (input.s("glob").takeIf { it.isNotEmpty() }?.let { " ($it)" } ?: "")
    "WebFetch" -> input.s("url")
    "WebSearch" -> input.s("query")
    "Task", "Agent" -> input.s("description").ifEmpty { input.s("subagent_type") }
    "TodoWrite" -> "${(input["todos"] as? JsonArray)?.size ?: 0} items"
    "Skill" -> input.s("skill")
    else -> if (input.isEmpty()) "" else truncate(input.entries.joinToString(" ") { (k, v) -> "$k=" + v.toString() }, 140)
}

/** "mcp__crundi__show_image" -> "show_image", as a phone has no room for the server's name. */
fun toolLabel(name: String): String = if (name.startsWith("mcp__")) name.substringAfterLast("__") else name

/** A tool row's icon by its tool (build spec 3, 3.1). */
internal fun toolIcon(name: String): String = when {
    name == "Bash" -> "terminal"
    name == "Read" -> "file-text"
    name == "Edit" || name == "MultiEdit" || name == "Write" || name == "NotebookEdit" -> "pencil"
    name == "Grep" || name == "Glob" -> "search"
    name == "WebFetch" || name == "WebSearch" -> "globe"
    name == "Task" || name == "Agent" -> "network"
    name == "TodoWrite" -> "list"
    name.startsWith("mcp__") -> "server"
    else -> "zap"
}

/**
 * What a finished tool row says at its right (3.1): Read "212 lines",
 * Grep/Glob "4 files" or "12 matches", Edit "+18 −4" ([added], [removed]),
 * Write "+40", Bash "exit 1" when not 0, a failed call "failed". [bad] is
 * --bad; null says nothing (a running row has its timer instead).
 */
internal data class ToolResultWords(val text: String, val added: Int? = null, val removed: Int? = null, val bad: Boolean = false)

private val EXIT_CODE = Regex("(?m)^\\s*Exit code:? (\\d+)")
private val FOUND_FILES = Regex("^Found (\\d+) files?")

private fun count(n: Int, one: String, many: String) = "$n " + if (n == 1) one else many
private fun nonBlankLines(s: String) = s.lines().count { it.isNotBlank() }

/** The edits of an Edit or MultiEdit, each as its old and new text. */
internal fun editsOf(input: JsonObject): List<Pair<String, String>> =
    ((input["edits"] as? JsonArray)?.mapNotNull { it as? JsonObject } ?: listOf(input)).map { it.s("old_string") to it.s("new_string") }

internal fun toolResult(e: ChatEntry): ToolResultWords? {
    if (e.kind != "tool" || e.status == "running") return null
    val r = stripAnsi(e.result.orEmpty()).trim()
    if (e.name == "Bash") {
        val code = EXIT_CODE.find(r)?.groupValues?.get(1)?.toIntOrNull()
        return when {
            code != null && code != 0 -> ToolResultWords("exit $code", bad = true)
            e.isError -> ToolResultWords("failed", bad = true)
            else -> null
        }
    }
    if (e.isError) return ToolResultWords("failed", bad = true)
    return when (e.name) {
        "Read" -> if (r.isEmpty()) null else ToolResultWords(count(r.lines().size, "line", "lines"))
        "Write" -> ChatDiff.split(e.input.s("content")).size.let { ToolResultWords("+$it", added = it) }
        "Edit", "MultiEdit" -> {
            var add = 0
            var del = 0
            for ((a, b) in editsOf(e.input)) ChatDiff.lines(a, b, 0).let { add += it.added; del += it.removed }
            ToolResultWords(diffCountsText(add, del), added = add, removed = del)
        }
        "Glob" -> if (r.isEmpty() || r.startsWith("No files found")) ToolResultWords("0 files")
            else ToolResultWords(count(r.lines().count { it.isNotBlank() && !it.startsWith("(Results are truncated") }, "file", "files"))
        "Grep" -> {
            val found = FOUND_FILES.find(r)?.groupValues?.get(1)?.toIntOrNull()
            when {
                found != null -> ToolResultWords(count(found, "file", "files"))
                r.isEmpty() || r.startsWith("No matches found") || r.startsWith("No files found") -> ToolResultWords("0 matches")
                else -> ToolResultWords(count(nonBlankLines(r), "match", "matches"))
            }
        }
        else -> null
    }
}

/** A running row's time, m:ss. */
internal fun runClock(ms: Long): String {
    val s = (ms / 1000).coerceAtLeast(0)
    return "%d:%02d".format(s / 60, s % 60)
}

/** "Show all 1,204 lines" (D22). */
internal fun showAllWords(total: Int) = "Show all " + String.format(Locale.UK, "%,d", total) + " lines"

/** The latest TodoWrite row of the log: its checklist is shown open while it is the latest (3.1). ChatLog provides it. */
val LocalLatestTodo = compositionLocalOf<String?> { null }

/** The log's own text style: 13 / 1.5 in a panel, 15 / 1.6 on a phone. */
@Composable
internal fun chatBody() = DsChatLog.body(dsPhone())

// ─── The run of tool rows ───

/** A thinking's 1 px --line rule down the left, 6 in; what is drawn in it starts 12 after the rule. Tool rows have none. */
internal fun Modifier.runRule(): Modifier = this.padding(start = DsChatLog.RuleInset).drawBehind {
    val w = DsDimens.Hairline.toPx()
    drawLine(DsColors.Line, Offset(w / 2, 0f), Offset(w / 2, size.height), w)
}

/**
 * One 28-high row of the run (the web's cc-trow): [lead] (the tool's icon, a
 * group's chevron, or the spinner while it runs) on the message text's left
 * edge, as an answered permission's "Bash denied" (owner, issue 7: no rail,
 * no indent), [verb] 13 / 500, [arg] mono 12 --t2 with an ellipsis, [end] at
 * the right. The press and a running row's --bg2 (radius 8) reach 8 past
 * the text's edges, into the log's own padding. The whole row is the press.
 */
@Composable
internal fun RunRow(
    verb: String, arg: String, running: Boolean, onClick: (() -> Unit)?, clickLabel: String? = null,
    lead: @Composable () -> Unit, end: @Composable () -> Unit = {},
) {
    Row(
        Modifier.fillMaxWidth().bleed(DsChatLog.RowBleed).height(DsChatLog.RowH)
            .clip(DsChatLog.RowShape)
            .then(if (running) Modifier.background(DsColors.Bg2, DsChatLog.RowShape) else Modifier)
            .then(if (onClick != null) Modifier.clickable(onClickLabel = clickLabel, role = Role.Button, onClick = onClick) else Modifier)
            .padding(horizontal = DsChatLog.RowBleed),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Box(Modifier.size(DsDimens.IconRow), contentAlignment = Alignment.Center) { lead() }
        Text(verb, style = DsChatLog.Verb, maxLines = 1, softWrap = false)
        // The argument takes the room left, so the result words always end at the right.
        if (arg.isNotEmpty()) Text(arg, style = DsChatLog.Arg, maxLines = 1, overflow = TextOverflow.Ellipsis, softWrap = false, modifier = Modifier.weight(1f))
        else Spacer(Modifier.weight(1f))
        end()
    }
}

/**
 * Runs [x] out past its room on both sides (the web's margin 0 -8px), into
 * the padding around it: a tool row's press and fill, a question option's
 * --bg3 and hairline. Shared by the log's rows and the cards.
 */
internal fun Modifier.bleed(x: Dp): Modifier = layout { m, c ->
    val px = x.roundToPx()
    val wide = if (c.hasBoundedWidth) c.maxWidth + 2 * px else c.maxWidth
    val p = m.measure(c.copy(minWidth = wide.coerceAtMost(if (c.hasBoundedWidth) wide else c.minWidth), maxWidth = wide))
    layout((p.width - 2 * px).coerceAtLeast(0), p.height) { p.place(-px, 0) }
}

/** The spinner in a row's icon place, at the icon's size. */
@Composable
internal fun RowSpinner() = DsSpinner(Modifier.size(DsDimens.IconRow))

/**
 * How long a running row has run, m:ss mono, from [startMs] (when it began;
 * 0: from when it was first drawn). It ticks once a second only while it is
 * drawn: the row ends or scrolls off screen and the clock goes with it. Still
 * in pictures.
 */
@Composable
internal fun RunTime(startMs: Long) {
    val since = remember(startMs) { if (startMs > 0) startMs else System.currentTimeMillis() }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    if (!LocalInspectionMode.current) LaunchedEffect(since) {
        while (true) {
            now = System.currentTimeMillis()
            delay(1000 - ((now - since).coerceAtLeast(0) % 1000))
        }
    }
    Text(runClock(now - since), style = DsChatLog.Result, maxLines = 1)
}

/** "+18 −4" as words: a side that is 0 is left out ("+2" alone, as a Write's "+40"; never a --bad "−0"), "+0" when nothing changed. */
internal fun diffCountsText(added: Int, removed: Int): String = when {
    removed == 0 -> "+$added"
    added == 0 -> "−$removed"
    else -> "+$added −$removed"
}

/** [diffCountsText] with its figures in --ok and --bad. */
internal fun diffCounts(added: Int, removed: Int) = buildAnnotatedString {
    if (removed == 0 || added > 0) withStyle(SpanStyle(color = DsColors.Ok)) { append("+$added") }
    if (added > 0 && removed > 0) append(" ")
    if (removed > 0) withStyle(SpanStyle(color = DsColors.Bad)) { append("−$removed") }
}

/** A finished row's result words, "+18 −4" with its figures in --ok and --bad (a side that is 0 left out). */
@Composable
internal fun ResultWords(w: ToolResultWords) {
    if (w.added != null && w.removed != null) Text(diffCounts(w.added, w.removed), style = DsChatLog.Result, maxLines = 1) else Text(w.text, style = DsChatLog.Result.copy(color = if (w.bad) DsColors.Bad else if (w.added != null) DsColors.Ok else DsColors.T3), maxLines = 1)
}

// ─── A tool's detail ───

/** A row's opened detail: --bg2, radius 8, the input and the result (cut at 6000), scrolling past 340. */
@Composable
private fun DetailBox(content: @Composable () -> Unit) {
    SelectionContainer {
        Column(
            Modifier.padding(start = DsChatLog.RowPadStart, top = DsDimens.S1, bottom = DsDimens.S1).fillMaxWidth()
                .clip(DsDimens.ShapeCtl).background(DsColors.Bg2)
                .heightIn(max = DsChatLog.DetailMaxH).ownScrollBox().verticalScroll(rememberScrollState())
                .padding(horizontal = DsChatLog.BoxPadH, vertical = DsChatLog.BoxPadV),
            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) { content() }
    }
}

/** The open tool's detail: its input as it reads best, and what came back. Edit and Write are their diff (D22). */
@Composable
private fun ToolDetail(e: ChatEntry, latestTodo: Boolean) {
    val input = e.input
    when (e.name) {
        "Edit", "MultiEdit" -> {
            Column(Modifier.padding(start = DsChatLog.RowPadStart, top = DsDimens.S1, bottom = DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                for ((a, b) in editsOf(input)) DiffView(input.s("file_path"), a, b)
            }
            if (e.isError && !e.result.isNullOrEmpty()) DetailBox { ResultText(e) }
            return
        }
        "Write" -> {
            Box(Modifier.padding(start = DsChatLog.RowPadStart, top = DsDimens.S1, bottom = DsDimens.S1)) { DiffView(input.s("file_path"), "", input.s("content")) }
            if (e.isError && !e.result.isNullOrEmpty()) DetailBox { ResultText(e) }
            return
        }
        "TodoWrite" -> { DetailBox { TodoList(input) }; return }
    }
    DetailBox {
        when (e.name) {
            "Bash" -> {
                Text(input.s("command"), style = DsChatLog.Detail.copy(color = DsColors.T1))
                if (input.s("description").isNotEmpty()) Text(input.s("description"), style = DsType.Meta)
            }
            else -> Text(truncate(prettyJson(input), 4000), style = DsChatLog.Detail)
        }
        if (!e.result.isNullOrEmpty()) {
            Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
            ResultText(e)
        }
    }
}

@Composable
private fun ResultText(e: ChatEntry) =
    Text(truncate(stripAnsi(e.result.orEmpty()), DsChatLog.RESULT_CUT), style = DsChatLog.Detail.copy(color = if (e.isError) DsColors.Bad else DsColors.T3))

/** TodoWrite's checklist: check-square --ok done, play --t2 in progress, square --t3 pending; done items in --t3. */
@Composable
private fun TodoList(input: JsonObject) {
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        for (t in (input["todos"] as? JsonArray)?.mapNotNull { it as? JsonObject }.orEmpty()) {
            val st = t.s("status")
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                val (icon, tint) = when (st) {
                    "completed" -> "check-square" to DsColors.Ok
                    "in_progress" -> "play" to DsColors.T2
                    else -> "square" to DsColors.T3
                }
                DsIcon(icon, Modifier.padding(top = DsDimens.IconTop), size = DsDimens.IconRow, tint = tint)
                Text(t.s("content"), style = DsType.Desc.copy(color = if (st == "completed") DsColors.T3 else DsColors.T1))
            }
        }
    }
}

internal fun prettyJson(o: JsonElement): String = runCatching {
    kotlinx.serialization.json.Json { prettyPrint = true }.encodeToString(JsonElement.serializer(), o)
}.getOrDefault(o.toString())

/**
 * An edit as lines (D22, cc-diff): on --bg0, radius 10, a --line edge, mono
 * 12; the head is the path in --t3 and "+18 −4"; context in --t2, added on
 * --ok at 8% in --ok, removed on --bad at 8% in --bad, + and − in a 12
 * gutter. Over 400 lines, "Show all 1,204 lines". A Write is all added.
 */
@Composable
fun DiffView(path: String, old: String, new: String, modifier: Modifier = Modifier) {
    var all by remember(old, new) { mutableStateOf(false) }
    val d = remember(old, new, all) { ChatDiff.lines(old, new, if (all) Int.MAX_VALUE else ChatDiff.MAX_LINES) }
    Column(modifier.fillMaxWidth().clip(DsChatLog.DiffShape).background(DsColors.Bg0).border(DsDimens.Hairline, DsColors.Line, DsChatLog.DiffShape)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = DsChatLog.DiffPadH, vertical = DsChatLog.DiffHeadPadV),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            Text(path, style = DsChatLog.DiffText.copy(color = DsColors.T3), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            // A new file (Write) is all added: "+40", as its row says.
            ResultWords(if (old.isEmpty()) ToolResultWords("+${d.added}", added = d.added) else ToolResultWords("", added = d.added, removed = d.removed))
        }
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val wide = maxWidth
            SelectionContainer {
                Column(Modifier.heightIn(max = DsChatLog.DetailMaxH).ownScrollBox().verticalScroll(rememberScrollState()).horizontalScroll(rememberScrollState())) {
                    Column(Modifier.width(IntrinsicSize.Max).widthIn(min = wide).padding(vertical = DsDimens.S1)) {
                        for (l in d.lines) {
                            val (fill, ink) = when (l.kind) {
                                ChatDiff.Kind.Added -> DsChatLog.DiffAdd to DsColors.Ok
                                ChatDiff.Kind.Removed -> DsChatLog.DiffDel to DsColors.Bad
                                ChatDiff.Kind.Same -> Color.Transparent to DsColors.T2
                            }
                            Row(Modifier.fillMaxWidth().background(fill).padding(horizontal = DsChatLog.DiffPadH, vertical = DsChatLog.DiffLinePadV)) {
                                Text(
                                    when (l.kind) { ChatDiff.Kind.Added -> "+"; ChatDiff.Kind.Removed -> "−"; else -> " " },
                                    style = DsChatLog.DiffText.copy(color = ink), modifier = Modifier.width(DsChatLog.DiffGutter),
                                )
                                Text(l.text, style = DsChatLog.DiffText.copy(color = ink), softWrap = false, maxLines = 1)
                            }
                        }
                    }
                }
            }
        }
        if (d.cut) Box(Modifier.padding(horizontal = DsDimens.S2, vertical = DsDimens.S1)) {
            DsButton(showAllWords(d.total), { all = true }, variant = DsButtonVariant.Ghost, small = true)
        }
    }
}

// ─── Entries ───

/** What an entry's buttons do. Defaults do nothing, for screenshots. */
interface EntryActions {
    fun toggle(id: String) {}
    fun allow(e: ChatEntry, always: Boolean) {}
    fun deny(e: ChatEntry) {}
    fun answer(e: ChatEntry, answers: Map<String, String>, notes: Map<String, String> = emptyMap()) {}
    fun dismissQuestion(e: ChatEntry) {}
    /** A question card's half-made answer, kept from before (ChatDrafts), or null. */
    fun savedAnswer(e: ChatEntry): List<ChatDrafts.Pick>? = null
    /** The card's answer changed: keep it, so leaving the chat does not lose it. */
    fun keepAnswer(e: ChatEntry, picks: List<ChatDrafts.Pick>) {}
    fun factory(e: ChatEntry, choice: String, note: String? = null) {}
    fun factoryDiff(e: ChatEntry) {}
    /** A worker-job card's Cancel: POST /api/workers job-cancel. */
    fun cancelWorkerJob(e: ChatEntry) {}
    fun openAgent(toolUseId: String) {}
    fun media(m: ChatMedia) {}
}

/** The one line a homepool entry shows without a request to answer (1.5's fallback). */
internal const val HOMEPOOL_FALLBACK = "A homepool request: answer it in Homepool"

/**
 * One entry of the conversation (build spec 3, 3.1 and 3.2).
 * [open]: the ids of folded things (tools, thinking) the person opened.
 */
@Composable
fun ChatEntryView(
    e: ChatEntry,
    chatId: String,
    open: Set<String>,
    actions: EntryActions,
    agents: Map<String, ChatAgent> = emptyMap(),
    busy: Set<String> = emptySet(),
    factoryDiffs: Map<String, String> = emptyMap(),
) {
    when (e.kind) {
        "user" -> UserBubble(e, open, actions)
        "assistant-text" -> Assistant(e)
        "thinking" -> Thinking(e, open, actions)
        "tool" -> {
            val agent = agents[e.toolUseId]
            // No rail and no indent (owner, issue 7; the web's cc-entry of a tool): the icon on the text's edge.
            Column(Modifier.fillMaxWidth()) {
                if (agent != null && agent.kind != "task") AgentRow(agent, actions)
                else Tool(e, open, actions)
            }
            val media = if (e.status == "done") e.media(chatId) else emptyList()
            if (media.isNotEmpty()) MediaGroup(media, actions, Modifier.padding(top = DsDimens.S2))
        }
        "permission" -> PermissionCard(e, actions, busy = e.id in busy)
        "question" -> QuestionCard(e, actions, busy = e.id in busy)
        "factory-result" -> FactoryResultCard(e, actions, busy = e.id in busy, diff = factoryDiffs[e.id])
        "worker-job" -> WorkerJobCard(e, actions, busy = e.id in busy)
        // The plug of 1.5 (3.14): the request's card; one without a request to answer (never sent so) says where to answer it.
        "homepool" -> if (e.homepool?.requestId.isNullOrEmpty()) NoticeRow(HOMEPOOL_FALLBACK) else HomepoolCard(e, actions)
        "result" -> ResultLine(e)
        "goal-verdict" -> GoalVerdict(e)
        "notice" -> NoticeRow(e.text)
        "error" -> ErrorBox(e.text)
        "gone" -> {}
        else -> if (e.text.isNotEmpty()) NoticeRow(e.text)
    }
}

/**
 * Yours: right, --bg3 with a --line edge, radius 12 12 4 12, at most 85% wide; who wrote it above when it was not you.
 * Over [ChatFold.OVER] drawn lines it folds to [ChatFold.SHOW] with "Show more" (ChatFold.kt); [open] is the chat's open set.
 */
@Composable
private fun UserBubble(e: ChatEntry, open: Set<String> = emptySet(), actions: EntryActions? = null) {
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
        val by = when (e.by) { "owner" -> "Owner"; "system" -> "Crundi"; else -> e.by.takeIf { it.isNotEmpty() && it != "self" } }
        if (by != null) Text(by, style = DsType.Meta, modifier = Modifier.padding(end = DsDimens.S1, bottom = DsDimens.S05))
        androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth(DsChatLog.MineMaxShare), contentAlignment = Alignment.CenterEnd) {
            // Its links and paths are tappable too (open or copy), as on the web.
            val onPath = mv.obitech.crundi.ui.components.LocalPathTap.current
            val onLink = mv.obitech.crundi.ui.components.LocalLinkTap.current
            val text = remember(e.text, onPath != null, onLink != null) { mv.obitech.crundi.ui.components.linkifyPlain(e.text, onPath, onLink) }
            val style = chatBody()
            val density = LocalDensity.current
            // The width the text is drawn at: the bubble less its padding, each side rounded as Modifier.padding does. The
            // border takes no room (Modifier.border draws over the edge), so it is not taken off (F28).
            val pad = with(density) { DsChatLog.MinePadH.roundToPx() * 2 }
            val fold = rememberFoldMeasure(text, style, constraints.maxWidth - pad)
            val long = actions != null && fold != null && ChatFold.long(fold.lines)
            val key = ChatFold.key(e.id)
            val shut = long && key !in open
            val keep = LocalChatFoldKeep.current
            Column(
                Modifier.clip(DsChatLog.Mine).background(DsColors.Bg3)
                    .border(DsDimens.Hairline, DsColors.Line, DsChatLog.Mine)
                    .padding(start = DsChatLog.MinePadH, end = DsChatLog.MinePadH, top = DsChatLog.MinePadV, bottom = if (long) 0.dp else DsChatLog.MinePadV),
            ) {
                SelectionContainer {
                    Text(
                        text, style = style,
                        modifier = if (shut && fold != null) Modifier.foldedTo(with(density) { fold.showPx.toDp() }, fold.lastPx) else Modifier,
                    )
                }
                if (long) ChatFoldButton(!shut, {
                    actions?.toggle(key)
                    // Folded from its end: the bubble stays in view, never somewhere else in the log.
                    if (!shut) keep(e.id)
                })
            }
        }
    }
}

/** Claude's: plain text in Markdown. A reply being written just grows: no cursor (D16). */
@Composable
private fun Assistant(e: ChatEntry) {
    SelectionContainer { MarkdownText(e.text, look = DsTextLook.chat(dsPhone())) }
}

/** How long a thinking block that just ended stays open before it folds itself (the web's THINK_LINGER_MS). */
internal const val THINK_LINGER_MS = 5000L

/**
 * Thinking: a 28 row, a chevron turned when open, "Thinking" with the spinner
 * while it is live (no shimmer, no caret: D16); open, its text 12.5 --t2 by a
 * --line rule. Open while it thinks, folded 5 s after it ends, unless the
 * person opened or closed it. With no text: "Thought for ~12.0k tokens".
 */
@Composable
private fun Thinking(e: ChatEntry, openSet: Set<String>, actions: EntryActions) {
    // It just ended: stays open a little, then folds (a one-shot wait, nothing redraws meanwhile).
    var lingering by remember(e.id) { mutableStateOf(false) }
    var wasLive by remember(e.id) { mutableStateOf(e.streaming) }
    LaunchedEffect(e.streaming) {
        if (e.streaming) { wasLive = true; return@LaunchedEffect }
        if (!wasLive) return@LaunchedEffect
        wasLive = false
        lingering = true
        delay(THINK_LINGER_MS)
        lingering = false
    }
    val auto = e.streaming || lingering
    val open = e.id in openSet || (auto && "!" + e.id !in openSet)
    if (e.text.isEmpty() && !e.streaming) {
        Row(Modifier.height(DsChatLog.RowH), verticalAlignment = Alignment.CenterVertically) {
            Text("Thought" + (if (e.tokens > 0) " for ~${tokens(e.tokens)} tokens" else ""), style = DsChatLog.Think.copy(color = DsColors.T3))
        }
        return
    }
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.height(DsChatLog.RowH).clickable(onClickLabel = if (open) "Fold the thinking" else "Show the thinking", role = Role.Button) {
                actions.toggle(if (auto) "!" + e.id else e.id)
            },
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            DsIcon("chevron-right", Modifier.rotate(if (open) 90f else 0f), size = DsDimens.IconRow, tint = DsColors.T3)
            Text("Thinking", style = DsChatLog.Think)
            if (e.streaming) RowSpinner()
        }
        if (open && e.text.isNotEmpty()) Text(
            e.text, style = DsChatLog.ThinkText,
            modifier = Modifier.fillMaxWidth().runRule().padding(start = DsChatLog.RowPadStart).heightIn(max = OutputMaxH).ownScrollBox().verticalScroll(rememberScrollState()),
        )
    }
}

/**
 * A tool row (3.1): the tool's icon, its verb and argument, its result at the
 * right; running, the spinner and its time on --bg2. A press opens the detail
 * under it. TodoWrite's latest list is shown open.
 */
@Composable
private fun Tool(e: ChatEntry, openSet: Set<String>, actions: EntryActions) {
    val running = e.status == "running"
    val latestTodo = e.name == "TodoWrite" && LocalLatestTodo.current == e.id
    val open = e.id in openSet || (latestTodo && "!" + e.id !in openSet)
    RunRow(
        toolLabel(e.name), toolSummary(e.name, e.input), running,
        onClick = { actions.toggle(if (latestTodo) "!" + e.id else e.id) }, clickLabel = if (open) "Fold the call" else "Show the call",
        lead = { if (running) RowSpinner() else DsIcon(toolIcon(e.name), size = DsDimens.IconRow, tint = if (e.isError) DsColors.Bad else DsColors.T3) },
        // Worked out once per entry and input (an Edit's diff is not redone on every recomposition).
        end = { if (running) RunTime(e.at) else remember(e.id, e.input, e.status, e.result, e.isError) { toolResult(e) }?.let { ResultWords(it) } },
    )
    if (open) ToolDetail(e, latestTodo)
}

/** A subagent's row in the log (3.2.5): a tool row with `network`, its name and type, and "Transcript ›"; opens its view. */
@Composable
fun AgentRow(a: ChatAgent, actions: EntryActions) {
    val running = a.running || a.status.isEmpty()
    RunRow(
        a.subagentType.ifEmpty { "Agent" }, a.description, running,
        onClick = { actions.openAgent(a.toolUseId) }, clickLabel = "Open the agent's transcript",
        lead = { if (running) RowSpinner() else DsIcon("network", size = DsDimens.IconRow, tint = if (a.status == "failed") DsColors.Bad else DsColors.T3) },
        end = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                Text("Transcript", style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1)
                DsIcon("chevron-right", size = DsDimens.IconRow, tint = DsColors.T3)
            }
        },
    )
}

/** The height of each card when several pictures, clips or frames share a row, as the web's .wg-media-row. */
private val RowHeight = 200.dp

/**
 * What one show_* call showed, laid out as the web's mediaNode: several
 * pictures, clips and frames in one row that scrolls sideways (each a card of
 * the same height); a single one at its own size; sounds and files stacked,
 * after the row.
 */
@Composable
fun MediaGroup(media: List<ChatMedia>, actions: EntryActions, modifier: Modifier = Modifier) {
    val visual = media.filter { it.kind == "image" || it.kind == "video" || it.kind == "embed" }
    val rest = media - visual.toSet()
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        if (visual.size == 1) MediaView(visual[0], actions)
        else if (visual.isNotEmpty()) androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth()) {
            // No card is wider than most of the chat, so the next one always peeks in to say the row scrolls.
            val cap = maxWidth * 0.85f
            Row(Modifier.fillMaxWidth().ownScrollBox().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalAlignment = Alignment.Top) {
                for (m in visual) MediaView(m, actions, rowHeight = RowHeight, maxWidth = cap)
            }
        }
        for (m in rest) MediaView(m, actions)
    }
}

/**
 * A picture's frame (F88): its width from the width there is first, w =
 * min(available, 360, 420 * ratio), then h = w / ratio, so the frame keeps
 * the picture's shape at every width (a 360 dp phone, a narrow pane, a
 * bubble). A layout modifier rather than BoxWithConstraints: it sits in the
 * caption's IntrinsicSize.Min column, and a subcomposition cannot answer
 * intrinsic measurements.
 */
internal fun Modifier.mediaFrame(ratio: Float): Modifier = layout { measurable, constraints ->
    val cap = minOf(MediaMaxW.toPx(), MediaMaxH.toPx() * ratio)
    val w = (if (constraints.hasBoundedWidth) minOf(constraints.maxWidth.toFloat(), cap) else cap).roundToInt().coerceAtLeast(constraints.minWidth)
    val h = (w / ratio).roundToInt()
    val p = measurable.measure(androidx.compose.ui.unit.Constraints.fixed(w, h))
    layout(w, h) { p.place(0, 0) }
}

private val MediaMaxW = 360.dp
private val MediaMaxH = 420.dp

/**
 * A picture, clip, sound, file or frame Claude showed. [rowHeight]: drawn as
 * one card of a row, that tall and at most [maxWidth] wide.
 */
@Composable
fun MediaView(m: ChatMedia, actions: EntryActions, rowHeight: androidx.compose.ui.unit.Dp? = null, maxWidth: androidx.compose.ui.unit.Dp = DsDimens.MediaMaxW) {
    when (m.kind) {
        "image" -> Column(Modifier.width(IntrinsicSize.Min), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            val load = rememberMediaImage(m.path, 1280)
            val img = load.image
            // The picture's own shape, once loaded: the server does not always
            // send its size, and a guessed 16:10 frame left a tall screenshot
            // small in the middle of an empty box.
            val ratio = when {
                img != null && img.height > 0 -> img.width.toFloat() / img.height
                m.width > 0 && m.height > 0 -> m.width.toFloat() / m.height
                else -> 16f / 10f
            }.coerceIn(0.3f, 3f)
            // A size of its own from the ratio and the width there is (mediaFrame): in the caption's IntrinsicSize.Min
            // column an aspect ratio alone has no width, and a picture still loading (or a picture of the chat)
            // drew as a tiny box.
            val frame = if (rowHeight != null) Modifier.height(rowHeight).width((rowHeight * ratio).coerceIn(90.dp, maxWidth))
            else Modifier.mediaFrame(ratio)
            Box(
                // Loading: the still --bg2 frame with the spinner, which runs only while it loads (no sweep).
                frame.clip(DsChatLog.MediaShape).background(DsColors.Bg2)
                    .border(DsDimens.Hairline, DsColors.Line, DsChatLog.MediaShape)
                    .then(if (img != null) Modifier.clickable { actions.media(m) } else Modifier),
                contentAlignment = Alignment.Center,
            ) {
                when {
                    img != null -> Image(img, contentDescription = m.caption.ifEmpty { "Image" }, contentScale = ContentScale.Fit, modifier = Modifier.fillMaxSize())
                    load.failed -> LoadFailed(load.retry, compact = rowHeight != null)
                    load.loading -> DsSpinner()
                }
            }
            if (m.caption.isNotEmpty()) Text(m.caption, style = DsType.Meta.copy(color = DsColors.T2), maxLines = if (rowHeight != null) 2 else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis, modifier = Modifier.fillMaxWidth())
        }
        // A video is a preview the size of a picture's; it plays when opened.
        "video" -> if (m.path != null) Column(Modifier.width(IntrinsicSize.Min), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            VideoPreview(m, rowHeight = rowHeight, maxWidth = maxWidth) { actions.media(m) }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(m.caption.ifEmpty { m.filename.ifEmpty { "Video" } }, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                mv.obitech.crundi.ui.ds.DsIconButton("download", "Download", { actions.media(m.copy(kind = "file-video")) }, row = true)
            }
        } else FileCard(m, actions)
        "audio" -> if (m.path != null) AudioCard(m) { actions.media(m.copy(kind = "file-audio")) } else FileCard(m, actions)
        "embed" -> EmbedItem(m, actions, maxWidth = if (rowHeight != null) maxWidth else null)
        else -> FileCard(m, actions)
    }
}

/** A file to download (or anything that cannot be shown here): a ds-card row, its icon, name and size (mono), Download. */
@Composable
private fun FileCard(m: ChatMedia, actions: EntryActions) {
    val (icon, label) = when (m.kind) {
        "video" -> "film" to m.caption.ifEmpty { "Video" }
        "audio" -> "music" to m.caption.ifEmpty { "Audio" }
        else -> "file" to m.filename.ifEmpty { "File" }
    }
    Row(
        Modifier.widthIn(max = DsDimens.MediaMaxW).fillMaxWidth().clip(DsDimens.ShapeCard).background(DsColors.Bg2)
            .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard).padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
    ) {
        DsIcon(icon, size = DsDimens.Icon, tint = DsColors.T2)
        Column(Modifier.weight(1f)) {
            Text(label, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val meta = listOfNotNull(
                m.filename.takeIf { it.isNotEmpty() && it != label },
                if (m.size > 0) bytes(m.size) else null,
                if (m.durationSec > 0) "%d:%02d".format(m.durationSec.toInt() / 60, m.durationSec.toInt() % 60) else null,
            ).joinToString(" · ")
            if (meta.isNotEmpty()) Text(meta, style = DsType.Meta.merge(DsType.Figures), maxLines = 1)
            if (m.kind != "file" && m.caption.isNotEmpty() && m.caption != label) Text(m.caption, style = DsType.Desc, maxLines = 2)
            // Its download, here on the card: progress, then where it went.
            val dl = m.path?.let { mv.obitech.crundi.MediaDownloads.states[it] }
            when {
                dl == null -> {}
                dl.failed -> Text("Download failed", style = DsType.Meta.copy(color = DsColors.Bad))
                dl.savedWhere != null -> Text("Saved to " + dl.savedWhere, style = DsType.Meta.copy(color = DsColors.Ok), maxLines = 2)
                else -> Column(Modifier.padding(top = DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                    if (dl.total > 0) androidx.compose.material3.LinearProgressIndicator(progress = { (dl.done.toFloat() / dl.total).coerceIn(0f, 1f) }, color = DsColors.T2, trackColor = DsColors.Bg3, modifier = Modifier.fillMaxWidth().height(DsDimens.S1))
                    else androidx.compose.material3.LinearProgressIndicator(color = DsColors.T2, trackColor = DsColors.Bg3, modifier = Modifier.fillMaxWidth().height(DsDimens.S1))
                    Text("Downloading" + (if (dl.done > 0) " · " + bytes(dl.done) + (if (dl.total > 0) " of " + bytes(dl.total) else "") else "…"), style = DsType.Meta)
                }
            }
        }
        val busy = m.path?.let { mv.obitech.crundi.MediaDownloads.states[it] }?.let { it.savedWhere == null && !it.failed } == true
        DsButton(if (busy) "Downloading" else "Download", { actions.media(m) }, small = true, icon = "download", enabled = !busy)
    }
}

/** The turn's result line (3.1): mono 12 --t3, centred, "12.4s · $0.0421", over a --line hairline. A failed turn is an error row. */
@Composable
private fun ResultLine(e: ChatEntry) {
    if (e.subtype.isNotEmpty() && e.subtype != "success") { ErrorBox(e.text.ifEmpty { e.subtype }); return }
    val bits = listOfNotNull(
        if (e.durationMs > 0) "%.1fs".format(Locale.UK, e.durationMs / 1000.0) else null,
        if (e.costUsd > 0) "$" + "%.4f".format(Locale.UK, e.costUsd) else null,
    )
    Column(Modifier.fillMaxWidth()) {
        Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
        if (bits.isNotEmpty()) Text(bits.joinToString(" · "), style = DsChatLog.TurnResult, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = DsDimens.S1))
    }
}

/** "Goal not yet met · check 2" (/goal): a --warn-dim row, its head in --warn, then what is still missing. */
@Composable
private fun GoalVerdict(e: ChatEntry) {
    Column(
        Modifier.fillMaxWidth().clip(DsDimens.ShapeCtl).background(DsColors.WarnDim).padding(horizontal = DsChatLog.BoxPadH, vertical = DsChatLog.BoxPadV),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S05),
    ) {
        val n = (e.raw["n"] as? JsonPrimitive)?.contentOrNull ?: "1"
        Text("Goal not yet met · check $n", style = DsChatLog.GoalHead)
        Text(e.text, style = DsType.Desc.copy(color = DsColors.T1))
    }
}

/** A notice (3.1): 12.5 --t3, centred. */
@Composable
internal fun NoticeRow(text: String) {
    Text(text, style = DsChatLog.Notice, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
}

/** An error row (3.1): --bad text on --bad-dim, radius 8, padding 8 12. */
@Composable
internal fun ErrorBox(text: String) {
    SelectionContainer {
        Text(
            text, style = DsChatLog.ErrorText,
            modifier = Modifier.fillMaxWidth().clip(DsDimens.ShapeCtl).background(DsColors.BadDim).padding(horizontal = DsChatLog.BoxPadH, vertical = DsChatLog.BoxPadV),
        )
    }
}

/** The in-log activity row: a turn that streams nothing still shows it is alive ("Working…", "Thinking", "Compacting the conversation…"). */
@Composable
fun ActivityRow(label: String) {
    Row(Modifier.heightIn(min = DsChatLog.RowH), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        RowSpinner()
        Text(label, style = DsType.Desc)
    }
}

// ─── Its own sizes ───

/** A run's output before it scrolls. */
private val OutputMaxH = 260.dp
