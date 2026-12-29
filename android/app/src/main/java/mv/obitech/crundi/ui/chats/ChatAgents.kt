package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.layout.ColumnScope
import mv.obitech.crundi.ui.ds.DsPopoverPanel
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull
import mv.obitech.crundi.api.model.ChatAgent
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.ds.DsRow2
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.ds.dsWorkTime
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * Subagents and background commands in the chat's header (build spec 3,
 * 3.7.2; the web's Region A): what the two buttons count and say, and the
 * order and words of their lists. Pure, for the header, the phone sheet and
 * the tests (AgentsListTest).
 */
object ChatAgentsList {
    /** The two kinds: "agent" (subagents) and "task" (background commands). */
    const val AGENT = "agent"
    const val TASK = "task"

    /** What is on show of [kind] (not put away): running first, then the most recently finished; ties keep their order. */
    fun shown(agents: Map<String, ChatAgent>, kind: String): List<ChatAgent> {
        val all = agents.values.filter { !it.dismissed && (it.kind == TASK) == (kind == TASK) }
        return all.withIndex().sortedWith(
            compareBy<IndexedValue<ChatAgent>> { if (running(it.value)) 0 else 1 }
                .thenByDescending { if (running(it.value)) 0L else it.value.endedAt }
                .thenBy { it.index },
        ).map { it.value }
    }

    /** Running: the web's agentRunning (no status yet counts). */
    fun running(a: ChatAgent) = a.status == "running" || a.status.isEmpty()

    /** The row's name: a command's description, an agent's description or "<type> agent". */
    fun label(a: ChatAgent): String = if (a.kind == TASK) a.description.ifEmpty { a.summary.ifEmpty { "Background task" } }
    else a.description.ifEmpty { if (a.subagentType.isNotEmpty()) a.subagentType + " agent" else "Agent" }

    /** The row's second line: type, then what it does now or how it ended, then its tokens ("Explore · Reading README.md", "Finished · 18.2k tokens"). */
    fun sub(a: ChatAgent): String {
        val bits = ArrayList<String>()
        if (a.subagentType.isNotEmpty()) bits += a.subagentType
        if (running(a)) bits += a.doing.ifEmpty { "Running" }
        else bits += when (a.status) { "completed", "" -> "Finished"; "failed" -> "Failed"; "stopped" -> "Stopped"; else -> a.status.replaceFirstChar { it.uppercase() } }
        tokens(a).takeIf { it > 0 }?.let { bits += DsTokens.words(it) + " tokens" }
        return bits.joinToString(" · ")
    }

    /** Its tokens so far (usage.total_tokens), 0 when not known. */
    fun tokens(a: ChatAgent): Long = ((a.raw["usage"] as? JsonObject)?.get("total_tokens") as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() } ?: 0L

    /** When it started (ms), 0 when not known. */
    fun startedAt(a: ChatAgent): Long = ms(a.raw["startedAt"])

    /** How long it has run (or ran), "0:42"; null without a start. */
    fun time(a: ChatAgent, now: Long): String? {
        val from = startedAt(a).takeIf { it > 0 } ?: return null
        val to = if (running(a)) now else a.endedAt.takeIf { it > 0 } ?: ms(a.raw["endedAt"]).takeIf { it > 0 } ?: return null
        return dsWorkTime(to - from)
    }

    /** The status dot: live --ok while running, --t3 finished, --bad failed. */
    fun dot(a: ChatAgent): DsDotKind = when {
        running(a) -> DsDotKind.Ok
        a.status == "failed" -> DsDotKind.Bad
        else -> DsDotKind.Idle
    }

    /** The list's description: "2 running, 1 finished" (the failed among the finished). */
    fun description(list: List<ChatAgent>): String {
        val run = list.count(::running)
        val done = list.size - run
        return listOfNotNull(run.takeIf { it > 0 }?.let { "$it running" }, done.takeIf { it > 0 }?.let { "$it finished" }).joinToString(", ")
    }

    /** The button's title: "4 agents, 2 running" / "1 background command, all finished". */
    fun title(list: List<ChatAgent>, kind: String): String {
        val n = list.size
        val noun = if (kind == TASK) (if (n == 1) "background command" else "background commands") else (if (n == 1) "agent" else "agents")
        val run = list.count(::running)
        return "$n $noun, " + if (run > 0) "$run running" else "all finished"
    }

    fun listTitle(kind: String) = if (kind == TASK) "Commands" else "Agents"

    /** The closing line of each list. */
    fun note(kind: String) = if (kind == TASK) "A finished command leaves this list after 5 minutes. Its output stays on its row in the chat. Dismissing one does not stop it."
    else "A finished agent leaves this list after 5 minutes. Its transcript stays on its Agent row in the chat."

    /** The phone's "…" mark (O3e): live green while any runs, grey when all on show have finished, none when nothing is on show. */
    fun mark(agents: Map<String, ChatAgent>): DsDotKind? {
        val all = agents.values.filter { !it.dismissed }
        if (all.isEmpty()) return null
        return if (all.any(::running)) DsDotKind.Ok else DsDotKind.Idle
    }

    private fun ms(e: kotlinx.serialization.json.JsonElement?): Long {
        val p = e as? JsonPrimitive ?: return 0
        p.longOrNull?.let { return it }
        p.doubleOrNull?.let { return it.toLong() }
        return p.contentOrNull?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() } ?: 0
    }
}

/** Tokens in words, as the context meter writes them ("850", "18.2k", "1.2M"). */
internal object DsTokens {
    fun words(n: Long): String = mv.obitech.crundi.ui.ds.DsContext.used(n)
}

/**
 * One of the header's two buttons (3.7.2): `network` "Agents" or `terminal`
 * "Background commands", with the count of what is on show and the live
 * green dot while any runs; nothing at 0. A press opens its list ([open]).
 */
@Composable
internal fun ChatAgentsButton(kind: String, agents: Map<String, ChatAgent>, open: Boolean, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    val list = ChatAgentsList.shown(agents, kind)
    if (list.isEmpty()) return
    DsIconButton(
        if (kind == ChatAgentsList.TASK) "terminal" else "network",
        ChatAgentsList.title(list, kind),
        onOpen, modifier.testTag("agents-button-$kind"),
        open = open, count = list.size, live = list.any(ChatAgentsList::running),
    )
}

/**
 * The list a header button opens (3.7.2): a popover under the button on a
 * wider screen, a sheet on the phone. Title "Agents" / "Commands", the
 * running and finished counts, "Dismiss all" at its head; a two-line row per
 * one on show (status dot, name over what it does or how it ended, its
 * running time, chevron) with its own Dismiss beside it; the closing line.
 * A row opens the agent's view ([onOpenAgent]). Running times tick once a
 * second only while this is open and that row runs.
 */
@Composable
internal fun ChatAgentsPopover(
    kind: String, agents: Map<String, ChatAgent>,
    onOpenAgent: (String) -> Unit, onDismiss: (String) -> Unit, onDismissAll: () -> Unit, onClose: () -> Unit,
    /** False: the panel where it stands, not floating (pictures). */
    floating: Boolean = true,
    modifier: Modifier = Modifier,
) {
    val list = ChatAgentsList.shown(agents, kind)
    val head: (@Composable () -> Unit)? = if (list.isNotEmpty()) ({ DsButton("Dismiss all", onDismissAll, variant = DsButtonVariant.Ghost, small = true) }) else null
    val body: @Composable ColumnScope.() -> Unit = {
        if (list.isEmpty()) Text(
            if (kind == ChatAgentsList.TASK) "No background commands in this chat." else "No agents in this chat.",
            style = DsType.Desc, modifier = Modifier.padding(DsDimens.S2),
        )
        for (a in list) AgentListRow(a, { onOpenAgent(a.toolUseId) }, { onDismiss(a.toolUseId) })
    }
    val description = ChatAgentsList.description(list).ifEmpty { null }
    if (floating) DsPopover(expanded = true, onDismiss = onClose, title = ChatAgentsList.listTitle(kind), modifier = modifier, description = description, note = ChatAgentsList.note(kind), headAction = head, content = body)
    else DsPopoverPanel(ChatAgentsList.listTitle(kind), modifier, description, ChatAgentsList.note(kind), head, body)
}

/** One row of the list: DsRow2 with the status dot, the running time and Dismiss. */
@Composable
internal fun AgentListRow(a: ChatAgent, onOpen: () -> Unit, onDismiss: () -> Unit, now: () -> Long = System::currentTimeMillis) {
    val run = ChatAgentsList.running(a)
    var at by remember(a.toolUseId) { mutableLongStateOf(now()) }
    // Its time ticks while it runs and this row is drawn (the list is open); at rest nothing does.
    if (run && !LocalInspectionMode.current) LaunchedEffect(a.toolUseId) { while (true) { delay(1000L - now() % 1000L); at = now() } }
    DsRow2(
        ChatAgentsList.label(a), onOpen, Modifier.testTag("agent-row-" + a.toolUseId),
        sub = ChatAgentsList.sub(a),
        time = ChatAgentsList.time(a, at),
        status = { DsStatusDot(ChatAgentsList.dot(a), live = run) },
        action = { DsIconButton("x", "Dismiss " + ChatAgentsList.label(a), onDismiss, row = true) },
    )
}

/**
 * An agent's (or command's) own view (3.7.2): over the chat on the phone a
 * full sheet, elsewhere a sheet as wide as it stands. "‹ Agents" back to the
 * list, its name, one line (type, what it does or how it ended, "14 tools",
 * tokens), then its transcript drawn with the log's own rows.
 */
@Composable
internal fun ChatAgentView(a: ChatAgent?, chatId: String, open: Set<String>, actions: EntryActions, onBack: () -> Unit, onClose: () -> Unit) {
    // Its transcript, with no Cancel or Close of its own: an x in its head (F27), as the list's popover has.
    DsBottomSheet(onDismiss = onClose, title = a?.let(ChatAgentsList::label) ?: "Agent", closeButton = true) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            DsButton(if (a?.kind == ChatAgentsList.TASK) "Commands" else "Agents", onBack, icon = "chevron-left", variant = DsButtonVariant.Ghost, small = true)
        }
        if (a == null) {
            Text("This agent has gone.", style = DsType.Desc, modifier = Modifier.padding(horizontal = DsDimens.SheetRowPadH, vertical = DsDimens.S2))
            return@DsBottomSheet
        }
        val line = listOfNotNull(
            a.subagentType.ifEmpty { null },
            statusWord(a),
            a.count.takeIf { it > 0 }?.let { "$it tools" },
            ChatAgentsList.tokens(a).takeIf { it > 0 }?.let { DsTokens.words(it) + " tokens" },
        ).joinToString(" · ")
        Text(line, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = DsDimens.SheetRowPadH, vertical = DsDimens.S1))
        LazyColumn(Modifier.heightIn(max = DsDimens.ChatSheetListMaxH).padding(horizontal = DsDimens.SheetRowPadH, vertical = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            if (a.prompt.isNotEmpty()) item(key = "prompt") { ChatEntryView(ChatEntry("prompt-" + a.toolUseId, "user", text = a.prompt), chatId, open, actions) }
            items(a.messages, key = { "ag-" + it.id }) { e -> ChatEntryView(e, chatId, open, actions) }
            if (a.summary.isNotEmpty()) item(key = "summary") { ChatEntryView(ChatEntry("summary", "assistant-text", text = a.summary), chatId, open, actions) }
        }
    }
}

private fun statusWord(a: ChatAgent): String? = when {
    ChatAgentsList.running(a) -> a.doing.ifEmpty { "Running" }
    a.status == "failed" -> "Failed"
    a.status == "stopped" -> "Stopped"
    else -> "Finished"
}
