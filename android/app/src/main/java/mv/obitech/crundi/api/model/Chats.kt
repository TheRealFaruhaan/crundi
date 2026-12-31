package mv.obitech.crundi.api.model

import java.net.URI
import java.net.URLEncoder
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull
import mv.obitech.crundi.api.CrundiJson

/** What a chat is doing: the desktop's status dot. */
enum class AgentState(val wire: String) {
    Idle("idle"), Working("working"), NeedsInput("needs-input"), Waiting("waiting"), Exited("");

    companion object {
        fun of(s: String?): AgentState = when (s) {
            "working" -> Working
            "needs-input" -> NeedsInput
            "waiting" -> Waiting
            "idle" -> Idle
            else -> Exited
        }
    }
}

/** Who owns a chat or pane when it is not the owner's own. */
@Serializable data class Collaborator(val id: String = "", val name: String = "", val key: String = "")

/** A chat's place in a factory run. */
@Serializable data class FactoryRole(val runId: String = "", val role: String = "", val employeeId: String = "")

/**
 * The worker PC a chat's Claude runs on (claude-ui.js whereOf): its name,
 * whether it is connected now, and where its changes were last brought back.
 * Missing on older servers and on chats that run here.
 */
@Serializable data class ChatPc(
    val where: String = "",
    val name: String = "",
    val online: Boolean = false,
    val branch: String = "",
    val worktree: String = "",
    /** A "bring back" is under way on the server (capability "pc-pull"): whoever opens the chat now shows it. */
    val pulling: Boolean = false,
) {
    /** "on Studio PC", with "PC offline" while it is away (the web's term-pc-tag). */
    val badge: String get() = "on " + name.ifEmpty { "a PC" } + if (online) "" else " · PC offline"
}

/**
 * POST /api/ui-sessions/<id>/auto-title and /api/terminals/<id>/auto-title
 * ("Let Claude name it"): [at] "now" (named at once: [title], [long]) or
 * "next-turn" (Claude names it when it next can).
 */
@Serializable data class AutoTitle(
    @SerialName("when") val at: String = "",
    val title: String = "",
    val long: String = "",
    val titleBy: String = "",
)

/**
 * Whether a running chat can be switched into Bypass checks (capability
 * "chat-launch-bypass"): [ok], or not and [why] in the server's words
 * ("Claude Code refuses it while Crundi runs as root", "Only the owner can
 * turn this on"). Absent on an older server.
 */
@Serializable data class ChatBypass(val ok: Boolean = false, val why: String = "")

/**
 * How full a chat's context is (capability "chat-context"): [tokens] used,
 * the model's [window], and where Claude Code compacts ([compactAt]). 0 is
 * not known (no window: the meter shows the figure alone).
 *
 * With "chat-autocompact-live" (build spec 4, 2.4) also the auto-compact
 * window Claude Code runs with ([max], its maxTokens), where that comes from
 * ([source]: "model-default" is Auto, "settings" a saved size, "env" the
 * server's CLAUDE_CODE_AUTO_COMPACT_WINDOW, or what Claude Code says), and
 * [raisedFrom], the window Claude Code raised this conversation's from by
 * itself (0: it did not). Absent from an older server: 0 and "".
 */
@Serializable data class ChatContext(
    val tokens: Long = 0,
    val window: Long = 0,
    val compactAt: Long = 0,
    val max: Long = 0,
    val source: String = "",
    val raisedFrom: Long = 0,
)

/**
 * What a chat waits on (capability "chat-waiting-on"; src/chat-waiting.js):
 * [kind] permission, question, plan, homepool, pc, task or limit; [words]
 * as the server says them, with a command or path between backticks;
 * [target] where a press goes; [more] how many others wait besides.
 */
@Serializable data class ChatWaitingOn(
    val kind: String = "",
    val words: String = "",
    val target: JsonObject = JsonObject(emptyMap()),
    val more: Int = 0,
) {
    private fun s(k: String) = (target[k] as? JsonPrimitive)?.contentOrNull.orEmpty()
    /** The card it waits on (permission, question, homepool). */
    val entryId: String get() = s("entryId")
    /** The plan waits for approval. */
    val plan: Boolean get() = (target["plan"] as? JsonPrimitive)?.booleanOrNull == true
    /** The PC it waits on ("worker:<id>" or the worker's id). */
    val pc: String get() = s("pc")
    /** The background command it waits on. */
    val taskId: String get() = s("taskId")
    /** When the usage limit resets, epoch ms; 0 when not given. */
    val resetsAt: Long get() = (target["resetsAt"] as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() } ?: 0L
    /** The line as shown: the words, then "and 2 more" when others wait too. */
    val line: String get() = if (more > 0) "$words and $more more" else words
    /** It waits on the owner (a permission, a question, the plan, homepool, the PC, a terminal), not on a background task or the usage limit. */
    val onYou: Boolean get() = kind != "task" && kind != "limit"
    /** The header's state word while it lasts, phase 2's words with no timer: "Needs input" when it waits on the owner, else "Waiting". */
    val stateWord: String get() = if (onYou) "Needs input" else "Waiting"
}

/** A chat's or terminal's icon (capability "chat-icons"): one of ChatIcons' names, and a colour name or "" for the text's own. */
@Serializable data class ChatIcon(val name: String = "", val color: String = "")

/** One model the model menu offers (GET /api/chat-models, capability "chat-models"). */
@Serializable data class ChatModel(
    /** The alias Crundi sends ("opus", "fable"). */
    val id: String = "",
    /** The full id ("claude-opus-5-5"): a chat's modelId is matched against this, never by a part of it. */
    val full: String = "",
    val name: String = "",
    val description: String = "",
    /** The effort levels it takes, from low to max. */
    val efforts: List<String> = emptyList(),
    /** Its context window in tokens; 0 when not known. */
    val window: Long = 0,
)

/** GET /api/chat-models: the plan's models, from Claude Code itself ("claude") or Crundi's table until a chat has started ("fallback"). */
@Serializable data class ChatModels(val models: List<ChatModel> = emptyList(), val source: String = "")

/**
 * The defaults for new chats (GET and POST /api/chat-defaults, capability
 * "chat-defaults", the owner's only): [permissionMode] "" for Claude Code's
 * own setting, else a mode; [autocompact] "" for Auto unless set, "auto", or
 * a size in tokens as a number's digits ("400000").
 */
data class ChatDefaults(val permissionMode: String = "", val autocompact: String = "")

/**
 * What a setting change answered (effort, Ultracode, auto-compact, model):
 * the [value] now in force, [nextTurn] when a turn is running and it applies
 * from the next one, and [from] "next-start" for auto-compact, which takes
 * effect when the chat next starts. A live auto-compact pick (build spec 4,
 * 2.4) answers [from] "now" with Claude Code's reply in [said], or
 * "turn-end" when it is held until the running turn ends.
 */
data class ChatSettingChange(val value: String = "", val nextTurn: Boolean = false, val from: String = "", val said: String = "")

/**
 * The words of the chat's auto-compact choice: "" or "auto" and a size in
 * tokens are what the server sends (a number or "auto"); kept here as text.
 */
internal fun autocompactOf(el: JsonElement?): String = when (val p = el as? JsonPrimitive) {
    null -> ""
    else -> if (p.isString) p.contentOrNull.orEmpty() else (p.longOrNull ?: p.doubleOrNull?.toLong())?.toString().orEmpty()
}

/**
 * One model's auto-compact window as Claude Code has it saved (GET and POST
 * /api/claude-autocompact, capability "claude-autocompact-settings", the
 * owner's only; build spec 4, 2.5): [full] its id ("claude-opus-5-5"),
 * [name] "Opus 5.5", its context [window] (0 not known), [value] "auto" or a
 * size in tokens as digits, and [from] where that comes from ("model" its
 * own, "all" the top-level setting, "none" nothing saved: Auto).
 */
data class ClaudeAutocompactModel(
    val id: String = "",
    val full: String = "",
    val name: String = "",
    val window: Long = 0,
    val value: String = "auto",
    val from: String = "none",
) {
    val auto: Boolean get() = value.isEmpty() || value == "auto"
}

/**
 * Claude Code's saved auto-compact windows: the plan's [models] (Fable
 * first), [env] the server's CLAUDE_CODE_AUTO_COMPACT_WINDOW when set (it
 * wins over every saved value), and the [sizes] offered after Auto.
 */
data class ClaudeAutocompact(
    val models: List<ClaudeAutocompactModel> = emptyList(),
    val env: Long? = null,
    val sizes: List<Long> = emptyList(),
) {
    companion object {
        fun from(o: JsonObject): ClaudeAutocompact {
            fun JsonObject.s(k: String) = (this[k] as? JsonPrimitive)?.contentOrNull.orEmpty()
            fun JsonObject.n(k: String) = (this[k] as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() }
            val models = (o["models"] as? JsonArray)?.mapNotNull { el ->
                val m = el as? JsonObject ?: return@mapNotNull null
                val full = m.s("full").ifEmpty { m.s("id") }
                if (full.isEmpty()) return@mapNotNull null
                ClaudeAutocompactModel(
                    id = m.s("id"), full = full, name = m.s("name"), window = m.n("window") ?: 0L,
                    value = autocompactOf(m["value"]).ifEmpty { "auto" }, from = m.s("from").ifEmpty { "none" },
                )
            }.orEmpty()
            val sizes = (o["sizes"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.let { p -> p.longOrNull ?: p.doubleOrNull?.toLong() } }.orEmpty()
            return ClaudeAutocompact(models, o.n("env")?.takeIf { it > 0 }, sizes)
        }
    }
}

/** The PC to show for a chat: only when it runs on one ([where] "worker:<id>"); null otherwise. */
fun chatPcOf(where: String, pc: ChatPc?): ChatPc? = if (where.isNotEmpty() && pc != null) pc else null

/**
 * One item of `state.terminals[]` (and /api/ui-sessions): a chat, a terminal,
 * or a parked pane. [kind] says which: "ui" (chat), "terminal", "parked".
 */
@Serializable
data class Pane(
    val id: String,
    val project: String = "",
    /** The project's display name (capability "chat-project-name"); an older server leaves it out and the alias stands in. */
    val projectName: String = "",
    /** A chat or terminal of a worktree (capability "worktrees"): its folder's alias, id and branch. [project] stays the project's. */
    val worktree: PaneWorktree? = null,
    val title: String = "",
    val longTitle: String = "",
    /**
     * Who gave the title (capability "title-by"): "person" (typed: Claude leaves
     * it alone, and it is marked), "auto" (Claude's), "unknown" (from a save
     * made before this was recorded: left alone too), "" (nobody yet, or an
     * older server).
     */
    val titleBy: String = "",
    val order: Int = 0,
    val kind: String = "ui",
    /** "running", "exited", or "parked". */
    val status: String = "",
    val agentState: String? = null,
    val model: String = "",
    val permissionMode: String = "",
    val skipPermissions: Boolean = false,
    val sessionId: String = "",
    val background: Boolean = false,
    /** "", "proposed", "executing", "rejected". */
    val planStatus: String = "",
    /** The permission requests and questions this chat is waiting on. */
    val pending: List<JsonObject> = emptyList(),
    val collaborator: Collaborator? = null,
    val factory: FactoryRole? = null,
    /** "" here, "worker:<id>" when the chat's Claude runs on a PC. Older servers leave it out. */
    val where: String = "",
    /** The PC it runs on (name, online, branch); null here or on an older server. */
    val pc: ChatPc? = null,
    /** A terminal on a PC: the last notice the PC sent ("The PC did not have that conversation; starting fresh"). */
    val notice: String = "",
    // Parked panes only
    val paneKind: String = "",
    val shellOnly: Boolean = false,
    val parkedAt: Long = 0,
    val reason: String = "",
    val hasSession: Boolean = false,
    val tokens: Long = 0,
    val heavy: Boolean = false,
    /**
     * The parked card's token gauge (capability "parked-gauge"): the conversation's tokens against its own
     * model's window and Claude Code's auto-compact point. Null for a shell, a pane with no conversation, or
     * an older server: the card then draws a gauge with no window from [tokens] (none when they are 0), and is
     * long by [heavy] (ParkedCardModel.of).
     */
    val gauge: ParkedGauge? = null,
    /** Why it is long ("parked-gauge"): `{ tokens: bool, age: bool }`; read through [longByTokens]. Kept loose so another shape never breaks the row. */
    val long: JsonElement? = null,
    /** When the chat last started working, epoch ms; 0 when it is not working, or on a server without "chat-working-since". */
    val workingSince: Long = 0,
    /** What the chat waits on (capability "chat-waiting-on"); null when nothing, or on an older server. */
    val waitingOn: ChatWaitingOn? = null,
    /** The chat's or terminal's icon (capability "chat-icons"); null when it has none. */
    val icon: ChatIcon? = null,
) {
    val isChat get() = kind == "ui"
    val isTerminal get() = kind == "terminal"
    val isParked get() = kind == "parked"
    val state get() = AgentState.of(agentState)
    /** What to call it: the long title when there is one. */
    val label get() = longTitle.ifEmpty { title }
    val pendingEntries: List<ChatEntry> get() = pending.map { ChatEntry.from(it) }
    /** The PC this chat runs on, when it runs on one. */
    val runsOn: ChatPc? get() = chatPcOf(where, pc)
    /**
     * A parked conversation is long by its size alone (the owner's O2, 18 Dec): the server's `long.tokens`, or
     * [heavy] on a server without "parked-gauge". Age never makes it long.
     */
    val longByTokens: Boolean get() = longTokensOf(long) ?: heavy
}

/** A parked pane's gauge (the row's `gauge`, "parked-gauge"): [window] and [compactAt] 0 when not known. */
@Serializable
data class ParkedGauge(
    val tokens: Long = 0,
    /** The model the transcript names ("claude-opus-5-5"); "" when it names none. */
    val model: String = "",
    /** Its name as the model menu writes it ("Opus 5.5"); "" when unknown. */
    val modelName: String = "",
    val window: Long = 0,
    val compactAt: Long = 0,
)

/** `long.tokens` of a parked or resumable row, whatever shape it came in (an object, or a bare true or false); null when absent. */
internal fun longTokensOf(el: JsonElement?): Boolean? = when (el) {
    null, JsonNull -> null
    is JsonObject -> (el["tokens"] as? JsonPrimitive)?.booleanOrNull
    is JsonPrimitive -> el.booleanOrNull
    else -> null
}

/** POST /api/ui-sessions/create and /api/terminals/create answers. */
@Serializable data class Created(val id: String, val project: String = "", val title: String = "", val order: Int = 0, val kind: String = "", val forked: Boolean = false)

/** A conversation on disk that a chat can resume (GET /api/ui-sessions/resumable). */
/** A conversation the chooser offers again; [icon] the icon of the chat that last had it ("chat-icons"; null when none). */
@Serializable data class ResumableSession(
    val id: String, val title: String = "", val updatedAt: String = "", val sizeBytes: Long = 0, val tokens: Long = 0, val ageHours: Double = 0.0, val inUse: Boolean = false, val icon: ChatIcon? = null,
    /** From the transcript ("parked-gauge"): the model it names, its name, its window, Claude Code's auto-compact point; "" and 0 when unknown or on an older server. */
    val model: String = "",
    val modelName: String = "",
    val window: Long = 0,
    val compactAt: Long = 0,
    /** Long by its size (`long.tokens`); null on an older server, which is then long from HEAVY_TOKENS. */
    val long: JsonElement? = null,
)

/** GET /api/ui-sessions/preflight: is the conversation a new chat would continue a heavy one? */
@Serializable data class ChatPreflight(val latest: ResumableSession? = null, val heavy: Boolean = false)

/** Options for a new chat (POST /api/ui-sessions/create). Nulls are left to the server's defaults. */
data class NewChat(
    val project: String,
    val title: String? = null,
    val model: String? = null,
    /** low, medium, high, xhigh, max */
    val effort: String? = null,
    /** default, acceptEdits, plan, auto, dontAsk ("" = the person's default) */
    val permissionMode: String? = null,
    val skipPermissions: Boolean? = null,
    /** continue, new, resume, compact */
    val sessionMode: String? = null,
    val resumeId: String? = null,
    /** Where Claude runs: null for this server, "worker:<id>" for a PC (POST /api/workers chat-places). */
    val where: String? = null,
)

/** A slash command the chat offers (from ui-history / init). */
@Serializable data class SlashCommand(val name: String, val description: String = "", val argumentHint: String = "")

@Serializable data class ChatPlan(val text: String = "", val filePath: String = "", val at: Long = 0, val status: String = "")
@Serializable data class ChatSuggestion(val text: String = "", val uuid: String = "")

/**
 * Where a chat stands (capability "chat-recap"): Claude Code's own recap,
 * made after the chat sat idle for a while ([why] "idle") or when it was
 * resumed ("resumed"). It goes when the person closes it or sends a message.
 */
@Serializable data class ChatRecap(val text: String = "", val at: Long = 0, val why: String = "") {
    /** The card's caption. */
    val caption get() = if (why == "resumed") "Where this chat stands" else "While you were away"
    /** Which recap this is, to hide it here the moment it is closed or answered (before the server's recap:null). */
    val key get() = "$at:$text"
}
/** A message sent mid-turn, not yet taken by Claude. state: sent, queued (can be recalled), started. */
@Serializable data class PendingInjection(val text: String = "", val uuid: String = "", val state: String = "sent")

/**
 * What a send answered: [injected] means it went in mid-turn and shows later (see [PendingInjection]). [command]
 * names an internal command the server ran instead of sending the text ("autocompact": a typed /autocompact, build
 * spec 4, 2.4): no message goes to Claude, so nothing waits in the drawer; its notice comes through the stream. ""
 * for a message, and from an older server.
 */
@Serializable data class SendResult(
    val injected: Boolean = false,
    val uuid: String = "",
    val command: String = "",
    /** A typed /autocompact sent during a turn: "turn-end", the server holds it until the turn ends (F73); else "now" or "". */
    val from: String = "",
    /** The size a held /autocompact sets ("auto" or its count; "" when the server could not read it). */
    val autocompact: JsonElement? = null,
    /** The command as typed ("/autocompact 500k"), for the held row. */
    val text: String = "",
) {
    /** Whether the sent text waits in the drawer as "Sending" until Claude takes it: a message sent mid-turn, never an internal command. */
    fun waits(wasBusy: Boolean): Boolean = command.isEmpty() && (injected || wasBusy)

    /** A typed /autocompact held for the turn's end: shown as "Held · until this turn ends" until it goes (build spec 4, F73). */
    val held: Boolean get() = command == "autocompact" && from == "turn-end"

    /** The held size, as the model row reads a pick: "auto", a count, or "". */
    val heldValue: String get() = autocompactOf(autocompact)
}

/** One option of a question (AskUserQuestion). */
@Serializable data class QuestionOption(val label: String = "", val description: String = "")
@Serializable data class Question(val question: String = "", val header: String = "", val options: List<QuestionOption> = emptyList(), val multiSelect: Boolean = false)

/** A picture, video, audio clip, file or frame Claude showed with show_image/... under a tool call. */
data class ChatMedia(
    /** image, video, audio, file, embed */
    val kind: String,
    /** Server path to fetch it with the client (images, video, audio, file downloads, embed HTML). */
    val path: String? = null,
    val posterPath: String? = null,
    /** An https address to open outside the app (embeds of other sites). */
    val openUrl: String? = null,
    val caption: String = "",
    val filename: String = "",
    val size: Long = 0,
    val width: Int = 0,
    val height: Int = 0,
    val durationSec: Double = 0.0,
    val title: String = "",
    val provider: String = "",
    /** An embed's frame address (a site's own player, or any https page), loaded live in the chat. */
    val src: String? = null,
    /** An embed's box when it has no aspect (w:h in [width]/[height]): its stated width and height, in dp. */
    val frameWidth: Int = 0,
    val frameHeight: Int = 0,
)

/**
 * One entry of a chat's conversation. Kinds: user, assistant-text,
 * thinking, tool, permission, question, result, notice, error, gone (draw
 * nothing), goal-verdict, factory-result (a card with buttons), and any
 * other card kind Crundi adds. Fields not used by a kind are left at their
 * defaults; [raw] has everything the server sent.
 */
data class ChatEntry(
    val id: String,
    val kind: String,
    val seq: Long = 0,
    val text: String = "",
    /** Thinking: tokens so far when the reasoning text is withheld. */
    val tokens: Long = 0,
    val streaming: Boolean = false,
    /** user: who typed it when it was not the owner. */
    val by: String = "",
    // tool
    val toolUseId: String = "",
    val name: String = "",
    val input: JsonObject = JsonObject(emptyMap()),
    /** tool: running, done, unanswered. permission/question: pending, allowed, denied, unanswered. */
    val status: String = "",
    val result: String? = null,
    val isError: Boolean = false,
    // permission / question
    val requestId: String = "",
    val toolName: String = "",
    val displayName: String = "",
    val description: String = "",
    val title: String = "",
    val decisionReason: String = "",
    val requiresUserInteraction: Boolean = false,
    val suppressAlwaysAllow: Boolean = false,
    /** Has "Always allow" suggestions the CLI can write as a rule. */
    val hasSuggestions: Boolean = false,
    /** A collaborator's or employee's request, answered elsewhere. */
    val escalated: Boolean = false,
    val answeredInput: JsonObject? = null,
    // result
    val subtype: String = "",
    val costUsd: Double = 0.0,
    val durationMs: Long = 0,
    val numTurns: Int = 0,
    /**
     * tool: the batch it belongs to (the id of the batch's first tool entry)
     * and that batch's one-line label, from Claude Code's tool-use summaries.
     * Both arrive later, by a patch; empty until then (and on older servers).
     */
    val group: String = "",
    val groupSummary: String = "",
    /** When it happened, epoch ms (capability "chat-times"); 0 from an older server, which then shows no day markers. */
    val at: Long = 0,
    val raw: JsonObject = JsonObject(emptyMap()),
) {
    val isPending get() = (kind == "permission" || kind == "question") && status == "pending"

    /** A homepool request's card (kind "homepool", capability "homepool-in-chat"); null for any other kind. */
    val homepool: ChatHomepoolRequest? get() = if (kind == "homepool") ChatHomepoolRequest.of(raw) else null

    /** The questions of a question entry (AskUserQuestion's input). */
    val questions: List<Question>
        get() = (input["questions"] as? JsonArray)?.mapNotNull { runCatching { CrundiJson.decodeFromJsonElement(Question.serializer(), it) }.getOrNull() }.orEmpty()

    /** What a tool call is about in one line: its command, file, address or pattern. */
    val summary: String
        get() {
            for (k in listOf("command", "file_path", "path", "url", "pattern", "query", "description", "prompt", "host")) {
                val v = (input[k] as? JsonPrimitive)?.contentOrNull
                if (!v.isNullOrBlank()) return v
            }
            return ""
        }

    /** What Claude showed under this call (show_image, show_video, show_audio, show_file, show_embed). */
    fun media(chatId: String): List<ChatMedia> = ChatMediaParser.parse(chatId, this)

    /** A worker-job card's job (a command a chat ran on a PC with worker_run); every field optional. */
    val workerJob: WorkerJob get() = workerJobOf(raw)

    /** The same entry with a patch from the server applied. */
    fun patched(patch: JsonObject): ChatEntry = from(JsonObject(raw + patch))

    companion object {
        fun from(o: JsonObject): ChatEntry {
            fun s(k: String) = (o[k] as? JsonPrimitive)?.contentOrNull ?: ""
            fun b(k: String) = (o[k] as? JsonPrimitive)?.booleanOrNull ?: false
            fun l(k: String) = (o[k] as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() } ?: 0L
            fun d(k: String) = (o[k] as? JsonPrimitive)?.doubleOrNull ?: 0.0
            val result = o["result"]
            return ChatEntry(
                id = s("id"), kind = s("kind"), seq = l("seq"), text = s("text"), tokens = l("tokens"), streaming = b("streaming"), by = s("by"),
                toolUseId = s("toolUseId"), name = s("name"), input = o["input"] as? JsonObject ?: JsonObject(emptyMap()),
                status = s("status"),
                result = when (result) { null -> null; is JsonPrimitive -> result.contentOrNull; else -> result.toString() },
                isError = b("isError"),
                requestId = s("requestId"), toolName = s("toolName"), displayName = s("displayName"), description = s("description"), title = s("title"),
                decisionReason = s("decisionReason"), requiresUserInteraction = b("requiresUserInteraction"), suppressAlwaysAllow = b("suppressAlwaysAllow"),
                hasSuggestions = (o["suggestions"] as? JsonArray)?.isNotEmpty() == true,
                escalated = b("escalated"), answeredInput = o["answeredInput"] as? JsonObject,
                subtype = s("subtype"), costUsd = d("costUsd"), durationMs = l("durationMs"), numTurns = l("numTurns").toInt(),
                group = s("group"), groupSummary = s("groupSummary"),
                at = l("at"),
                raw = o,
            )
        }
    }
}

/**
 * A homepool request answered in the chat (an entry of kind "homepool",
 * src/webapp.js emitHomepool; capability "homepool-in-chat"): what was asked
 * ([kind] chat, project, software or browser, its [name], the [networks] it
 * asked for, the [reason]), the owner's networks to choose from
 * ([choices]), and once decided, [status] approved or refused, [by] where
 * (chat, settings, approvals) and the limits it was approved with.
 */
data class ChatHomepoolRequest(
    val requestId: String = "",
    val kind: String = "",
    val name: String = "",
    val networks: List<String> = emptyList(),
    val reason: String = "",
    val project: String = "",
    /** The networks the owner can pick from: id to name. */
    val choices: List<Pair<String, String>> = emptyList(),
    /** pending, approved or refused. */
    val status: String = "pending",
    /** Where it was decided: chat, settings or approvals; "" while pending. */
    val by: String = "",
    val keyNetworks: List<String> = emptyList(),
    /** Epoch ms; 0 never (or not decided). */
    val expiresAt: Long = 0,
    val dailyCapMb: Int = 0,
    val fallbackToServer: Boolean = false,
) {
    val pending: Boolean get() = status == "pending"

    companion object {
        fun of(o: JsonObject): ChatHomepoolRequest {
            fun s(k: String, from: JsonObject? = o) = (from?.get(k) as? JsonPrimitive)?.contentOrNull.orEmpty()
            fun ids(el: JsonElement?) = (el as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
            val req = o["req"] as? JsonObject
            val decided = o["decided"] as? JsonObject
            val key = decided?.get("key") as? JsonObject
            return ChatHomepoolRequest(
                requestId = s("requestId"), kind = s("kind", req), name = s("name", req), networks = ids(req?.get("networks")),
                reason = s("reason", req), project = s("project", req),
                choices = (o["networks"] as? JsonArray)?.mapNotNull { n -> (n as? JsonObject)?.let { s("id", it) to s("name", it) }?.takeIf { it.first.isNotEmpty() } }.orEmpty(),
                status = s("status").ifEmpty { "pending" }, by = s("by", decided),
                keyNetworks = ids(key?.get("networks")),
                expiresAt = (key?.get("expiresAt") as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() } ?: 0L,
                dailyCapMb = (key?.get("dailyCapMb") as? JsonPrimitive)?.let { it.intOrNull ?: it.doubleOrNull?.toInt() } ?: 0,
                fallbackToServer = (key?.get("fallbackToServer") as? JsonPrimitive)?.booleanOrNull ?: false,
            )
        }
    }
}

/**
 * A "worker-job" entry read leniently: the server's job view (src/workers-jobs.js
 * view()) with the entry's id and kind on top, patched live. Any field may be
 * missing or of an unexpected type; those fall back to their defaults.
 */
fun workerJobOf(o: JsonObject): WorkerJob {
    fun p(k: String, from: JsonObject = o) = from[k] as? JsonPrimitive
    fun s(k: String, from: JsonObject = o) = p(k, from)?.takeIf { it.isString || it.booleanOrNull == null }?.contentOrNull
    fun l(k: String, from: JsonObject = o) = p(k, from)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() }
    fun b(k: String, from: JsonObject = o) = p(k, from)?.booleanOrNull
    val art = (o["artifacts"] as? JsonObject)?.let { a ->
        WorkerJobArtifacts(path = s("path", a).orEmpty(), bytes = l("bytes", a) ?: 0, count = (l("count", a) ?: 0).toInt(), expired = b("expired", a) ?: false)
    }
    val copy = (o["copy"] as? JsonObject)?.let { c ->
        WorkerJobCopy(files = (l("files", c) ?: 0).toInt(), sent = (l("sent", c) ?: 0).toInt(), bytes = l("bytes", c) ?: 0, removed = (l("removed", c) ?: 0).toInt())
    }
    val notes = (o["notes"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.takeIf { n -> n.isNotBlank() } }.orEmpty()
    val state = s("state").orEmpty()
    return WorkerJob(
        job = s("job").orEmpty(), worker = s("worker"), workerId = s("workerId"), project = s("project"),
        command = s("command").orEmpty(), source = s("source"), branch = s("branch"), commit = s("commit"), cwd = s("cwd").orEmpty(),
        state = state,
        // Older or partial entries may lack "running": the finished states say it isn't.
        running = b("running") ?: (state.isNotEmpty() && state !in setOf("done", "failed", "cancelled", "refused", "lost", "error")),
        phase = s("phase"), detail = s("detail"), offline = b("offline") ?: false,
        exitCode = l("exitCode")?.toInt(), durationMs = l("durationMs"), timedOut = b("timedOut"), cancelled = b("cancelled"),
        logBytes = l("logBytes") ?: 0, log = s("log"),
        artifacts = art, copy = copy, notes = notes, error = s("error").orEmpty(), tail = s("tail"),
    )
}

/** A subagent or background task bubble under a chat. */
data class ChatAgent(
    val toolUseId: String,
    /** agent or task */
    val kind: String = "agent",
    val description: String = "",
    val subagentType: String = "",
    val prompt: String = "",
    /** running, completed, failed, stopped, ... */
    val status: String = "",
    /** The step it is on now ("Reading README.md"). */
    val step: String = "",
    /** A model-written line on where it is, about every 30 s (Claude Code's agent progress summaries); empty on older servers. */
    val progress: String = "",
    val lastTool: String = "",
    val summary: String = "",
    val endedAt: Long = 0,
    val dismissed: Boolean = false,
    val count: Int = 0,
    /** Its own transcript, filled by agent-entry events (and on history). */
    val messages: List<ChatEntry> = emptyList(),
    val raw: JsonObject = JsonObject(emptyMap()),
) {
    val running get() = status == "running"
    /** What it is doing now, in one line: its progress line when it has one, else its step. */
    val doing get() = progress.ifEmpty { step }

    companion object {
        fun from(o: JsonObject, keep: List<ChatEntry> = emptyList()): ChatAgent {
            fun s(k: String) = (o[k] as? JsonPrimitive)?.contentOrNull ?: ""
            val msgs = (o["messages"] as? JsonArray)?.mapNotNull { (it as? JsonObject)?.let(ChatEntry::from) } ?: keep
            return ChatAgent(
                toolUseId = s("toolUseId"), kind = s("kind").ifEmpty { "agent" }, description = s("description"), subagentType = s("subagentType"),
                prompt = s("prompt"), status = s("status"), step = s("step"), progress = s("progress"), lastTool = s("lastTool"), summary = s("summary"),
                endedAt = (o["endedAt"] as? JsonPrimitive)?.let { it.longOrNull ?: it.doubleOrNull?.toLong() } ?: 0L,
                dismissed = (o["dismissed"] as? JsonPrimitive)?.booleanOrNull ?: false,
                count = (o["count"] as? JsonPrimitive)?.longOrNull?.toInt() ?: msgs.size,
                messages = msgs, raw = o,
            )
        }
    }
}

/**
 * Everything a chat screen shows, kept up to date by [ChatReducer] from the
 * socket's ui-history and ui-event messages.
 */
data class ChatState(
    val id: String,
    /** False until the first ui-history arrives. */
    val loaded: Boolean = false,
    /** As the snapshot says it: the project, or (a worktree's chat on some servers) the worktree's @ alias. */
    val project: String = "",
    /** A worktree's chat: its alias (the snapshot's `worktree.alias`); "" else. */
    val worktree: String = "",
    val title: String = "",
    /** running or exited */
    val status: String = "",
    val state: AgentState = AgentState.Idle,
    val sessionId: String = "",
    val model: String = "",
    val permissionMode: String = "",
    val skipPermissions: Boolean = false,
    val slashCommands: List<SlashCommand> = emptyList(),
    val totalCostUsd: Double = 0.0,
    val cwd: String = "",
    val messages: List<ChatEntry> = emptyList(),
    /** Subagent and task bubbles by tool use id, in the order they appeared. */
    val agents: Map<String, ChatAgent> = emptyMap(),
    val goal: JsonObject? = null,
    val plan: ChatPlan? = null,
    val suggestion: ChatSuggestion? = null,
    /** Where the chat stands, for someone coming back to it (capability "chat-recap"). */
    val recap: ChatRecap? = null,
    val pendingInjections: List<PendingInjection> = emptyList(),
    val factory: FactoryRole? = null,
    /** "" here, "worker:<id>" when Claude runs on a PC. */
    val where: String = "",
    /** That PC: its name and whether it is connected (meta events keep it current). */
    val pc: ChatPc? = null,
    /** Set when the Claude process ended (exit code). */
    val exitCode: Int? = null,
    /**
     * What Claude asked to say aloud (its speak tool, capability "chat-voice"),
     * newest last, the last few only. Events, never in the history: a screen
     * in voice mode plays the ones it has not played yet.
     */
    val voiceSays: List<VoiceSay> = emptyList(),
    // ─── Phase 3 (build spec 3, section 2): each null or empty from a server without its capability. ───
    /** Whether Bypass checks can be chosen in this chat ("chat-launch-bypass"). */
    val bypass: ChatBypass? = null,
    /** The model's full id from Claude Code's init ("claude-opus-5-5"); the model menu ticks by it. */
    val modelId: String = "",
    /** The effort in force (low, medium, high, xhigh, max; "chat-effort"). */
    val effort: String = "",
    /** Claude Code sends the effort per turn, so a change keeps the cache; false after it says it no longer does; null not known. */
    val perTurnEffort: Boolean? = null,
    /** Ultracode on ("chat-ultracode"), and whether the model offers it at all (null: not known). */
    val ultracode: Boolean = false,
    val ultracodeAvailable: Boolean? = null,
    /** The chat's own auto-compact choice ("chat-autocompact"): "" the default, "auto", or a size in tokens. */
    val autocompact: String = "",
    /** How full the context is ("chat-context"). */
    val context: ChatContext? = null,
    /**
     * An auto-compact pick the server holds until the running turn ends
     * ("chat-autocompact-live", D4): "auto" or a size's digits, "" none. Read
     * from the session or a meta event when the server names it.
     */
    val pendingAutocompact: String = "",
    /**
     * Counts the meta events that carry a live auto-compact change (one
     * naming both autocompact and context: the command's own) and the chat's
     * exit: a pick this screen holds as "From the end of this turn" lasts
     * until it moves (AutocompactWords.pending).
     */
    val autocompactSeq: Int = 0,
    /** When the chat started working, epoch ms; 0 when it is not working or not known ("chat-working-since"). */
    val workingSince: Long = 0,
    /** What it waits on ("chat-waiting-on"), worked out by the server only. */
    val waitingOn: ChatWaitingOn? = null,
    /** How many times the stream has said the project's scheduled messages changed ("chat-schedule-events"); the list reloads on each. */
    val scheduleSeq: Int = 0,
    /** Its icon ("chat-icons"). */
    val icon: ChatIcon? = null,
) {
    /** Its folder (F34): the worktree's alias, else the project as said. Files, drafts and scheduled messages are its. */
    val folder: String get() = worktree.ifEmpty { project }
    /** Its project (F34), never an @ alias: its picture and name, and widgets, are the project's. */
    val home: String get() = project.substringBefore('@')
    val busy get() = state == AgentState.Working || pendingInjections.isNotEmpty()
    /** The PC this chat runs on, when it runs on one. */
    val runsOn: ChatPc? get() = chatPcOf(where, pc)
    val exited get() = status == "exited" || exitCode != null
    /** Entries worth drawing (not "gone"). */
    val visible get() = messages.filter { it.kind != "gone" }
    /** The permission requests and questions waiting on the person, oldest first. */
    val waiting get() = messages.filter { it.isPending }
}

/** One `voice-say` event: [text] to say aloud, [at] when the server sent it (epoch ms). */
data class VoiceSay(val id: String, val text: String, val at: Long)

internal fun slashCommandsOf(el: JsonElement?): List<SlashCommand> = (el as? JsonArray)?.mapNotNull {
    when (it) {
        is JsonPrimitive -> it.contentOrNull?.let { n -> SlashCommand(n.removePrefix("/")) }
        is JsonObject -> (it["name"] as? JsonPrimitive)?.contentOrNull?.let { n ->
            SlashCommand(n.removePrefix("/"), (it["description"] as? JsonPrimitive)?.contentOrNull ?: "", (it["argumentHint"] as? JsonPrimitive)?.contentOrNull ?: "")
        }
        else -> null
    }
}.orEmpty()

/** Reads the result of a show_* tool call into [ChatMedia], as the desktop's toolMedia does. */
object ChatMediaParser {
    private val NAME = Regex("^[0-9a-f]{16}([.]poster)?[.](png|jpg|gif|webp|mp4|webm|mov|mp3|wav|ogg|m4a|flac|weba)$")
    private val EMBED = Regex("^[0-9a-f]{16}[.]embed$")
    private val ID = Regex("^[0-9a-f]{16}$")
    private val TOOL = Regex("show_(image|video|audio|file|embed)$")

    fun parse(chatId: String, e: ChatEntry): List<ChatMedia> {
        if (e.kind != "tool" || e.status != "done" || e.isError || !TOOL.containsMatchIn(e.name)) return emptyList()
        val r = runCatching { CrundiJson.parseToJsonElement(e.result ?: "").jsonObject }.getOrNull() ?: return emptyList()
        val items = (r["items"] as? JsonArray) ?: (r["images"] as? JsonArray)?.let { arr -> JsonArray(arr.map { JsonObject((it as JsonObject) + ("kind" to JsonPrimitive("image"))) }) } ?: return emptyList()
        return parseItems(chatId, items)
    }

    /**
     * Stored items (as the server's chat-media.js answers them) for the media
     * session [chatId]: a chat's show_* call, or what Cru showed in a reply
     * (session "cru-voice"). Anything that does not look like ours is left out.
     */
    fun parseItems(chatId: String, items: JsonArray): List<ChatMedia> {
        val sid = URLEncoder.encode(chatId, "UTF-8")
        fun media(name: String) = "/api/chat-media?session=$sid&name=${URLEncoder.encode(name, "UTF-8")}"
        return items.mapNotNull { el ->
            val i = el as? JsonObject ?: return@mapNotNull null
            fun s(k: String) = (i[k] as? JsonPrimitive)?.contentOrNull ?: ""
            fun n(k: String) = (i[k] as? JsonPrimitive)?.doubleOrNull ?: 0.0
            val base = ChatMedia(kind = s("kind"), caption = s("caption").take(200), filename = s("filename").take(200), size = n("size").toLong(),
                width = n("w").toInt(), height = n("h").toInt(), durationSec = n("duration"))
            when (s("kind")) {
                "embed" -> {
                    // As the web's parser: w:h is an aspect (16:9, 9:16), bounded
                    // so a forged item cannot ask for a huge frame; width and
                    // height are the box when there is no aspect.
                    val open = s("url").takeIf { it.startsWith("https://") }
                    fun bounded(k: String, max: Int) = n(k).toInt().takeIf { it in 1..max } ?: 0
                    val e = base.copy(
                        title = s("title").take(200), provider = s("provider").take(60),
                        width = bounded("w", 100), height = bounded("h", 100),
                        frameWidth = bounded("width", 2000), frameHeight = bounded("height", 1200),
                    )
                    if (s("name").isNotEmpty()) {
                        if (!EMBED.matches(s("name"))) null else e.copy(path = media(s("name")), openUrl = open)
                    } else {
                        val src = s("src").takeIf { it.startsWith("https://") && runCatching { URI(it).host }.getOrNull() != null }
                        if (src == null) null else e.copy(src = src, openUrl = open)
                    }
                }
                "file" -> if (!ID.matches(s("id"))) null else base.copy(path = "/api/chat-media/file?session=$sid&id=${s("id")}")
                "image", "video", "audio" -> if (!NAME.matches(s("name"))) null else base.copy(
                    path = media(s("name")),
                    posterPath = s("poster").takeIf { NAME.matches(it) }?.let { media(it) },
                )
                else -> null
            }
        }
    }
}
