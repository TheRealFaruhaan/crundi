package mv.obitech.crundi.api

import kotlinx.serialization.json.JsonObject
import mv.obitech.crundi.api.model.Attachment
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.api.model.ChatModels
import mv.obitech.crundi.api.model.ChatPreflight
import mv.obitech.crundi.api.model.ChatSchedule
import mv.obitech.crundi.api.model.ChatScheduleItem
import mv.obitech.crundi.api.model.Created
import mv.obitech.crundi.api.model.NewChat
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ResumableSession
import mv.obitech.crundi.api.model.SendResult
import mv.obitech.crundi.api.model.ChatSettingChange
import mv.obitech.crundi.api.model.ClaudeAutocompact
import mv.obitech.crundi.api.model.autocompactOf
import java.io.InputStream

/**
 * Chats (Claude in UI mode). The list of chats comes from the live state
 * ([CrundiClient.state], `terminals` of kind "ui"); a chat's conversation
 * streams over the socket ([CrundiClient.chat]). These are the actions.
 */
class ChatsApi internal constructor(private val rpc: Rpc) {
    private fun at(id: String, action: String) = "/api/ui-sessions/${seg(id)}/$action"

    /** Every chat with its project mark (GET /api/ui-sessions). The live state has the same list without marks. */
    suspend fun list(): List<Pane> = rpc.read(rpc.get("/api/ui-sessions"), "sessions", emptyList())

    /** Start a chat. Answers its id; open it with [CrundiClient.chat]. */
    suspend fun create(o: NewChat): Created = rpc.read(rpc.post("/api/ui-sessions/create", mapOf(
        "project" to o.project, "title" to o.title, "model" to o.model, "effort" to o.effort,
        "permissionMode" to o.permissionMode, "skipPermissions" to o.skipPermissions,
        "sessionMode" to o.sessionMode, "resumeId" to o.resumeId,
        // Only when a PC was picked: an older server never sees the field.
        "where" to o.where?.takeIf { it.isNotEmpty() },
    )), null)

    /** Is the conversation a new chat would continue heavy (big or old)? Offer "start fresh" if so. */
    suspend fun preflight(project: String): ChatPreflight = rpc.read(rpc.get("/api/ui-sessions/preflight", mapOf("project" to project)), null)

    /** Conversations on disk the person can resume (newest first, at most 30). */
    suspend fun resumable(project: String): List<ResumableSession> = rpc.read(rpc.get("/api/ui-sessions/resumable", mapOf("project" to project)), "sessions", emptyList())

    /** The whole conversation now (the socket's ui-history gives the same; this is for a one-off read). */
    suspend fun history(id: String): JsonObject = rpc.read(rpc.get(at(id, "history")), "session")

    /**
     * Send a message. Attachments are uploaded first ([attach]) and their
     * paths put into [text], as the desktop does. Mid-turn it is "injected":
     * it shows when Claude takes it, and can be recalled while queued.
     */
    suspend fun send(id: String, text: String): SendResult = rpc.read(rpc.post(at(id, "send"), mapOf("text" to text)), null)

    /** Take back a message sent mid-turn that Claude has not taken yet. True if it was. */
    suspend fun recall(id: String, uuid: String): Boolean = rpc.post(at(id, "cancel-queued"), mapOf("uuid" to uuid)).bool("cancelled") == true

    /** Stop: interrupt the turn (the desktop asks for a second tap). */
    suspend fun stop(id: String) { rpc.post(at(id, "interrupt")) }

    /** Close the chat (ends its Claude). A factory's Director refuses (ApiException 409). */
    suspend fun close(id: String) { rpc.post(at(id, "close")) }

    /** A rename by the person: the title is theirs from then on (the server holds it against Claude's automatic titles). */
    suspend fun rename(id: String, title: String): String = rpc.post(at(id, "rename"), mapOf("title" to title)).str("title") ?: title
    /** "Let Claude name it" (capability "title-by"): the person gives the title back. */
    suspend fun autoTitle(id: String): mv.obitech.crundi.api.model.AutoTitle = rpc.read(rpc.post(at(id, "auto-title")), null)

    /** Allow a permission request. [always]: true (write the CLI's rule), "session" (this chat only), or null. */
    suspend fun allow(id: String, requestId: String, always: Any? = null, updatedInput: JsonObject? = null) {
        rpc.post(at(id, "respond"), mapOf("requestId" to requestId, "behavior" to "allow", "always" to always, "updatedInput" to updatedInput))
    }

    suspend fun deny(id: String, requestId: String, message: String? = null) {
        rpc.post(at(id, "respond"), mapOf("requestId" to requestId, "behavior" to "deny", "message" to message))
    }

    /**
     * Answer a question (AskUserQuestion). [answers] maps each question's
     * text to the chosen label (several labels joined with ", " for a
     * multi-select, or the person's own words); [notes] optional per question.
     */
    suspend fun answer(id: String, entry: mv.obitech.crundi.api.model.ChatEntry, answers: Map<String, String>, notes: Map<String, String> = emptyMap()) {
        val input = entry.input.toMutableMap()
        input["answers"] = Uploads.toJson(answers)
        if (notes.isNotEmpty()) input["annotations"] = Uploads.toJson(notes.mapValues { mapOf("notes" to it.value) })
        rpc.post(at(id, "respond"), mapOf("requestId" to entry.requestId, "behavior" to "allow", "updatedInput" to JsonObject(input)))
    }

    /** Dismiss a question without answering. */
    suspend fun dismissQuestion(id: String, requestId: String) = deny(id, requestId, "The user dismissed the question.")

    /** Answer a question whose chat has since restarted (its card shows "unanswered"). */
    suspend fun answerClosed(id: String, entryId: String, answers: Map<String, String>, text: String? = null) {
        rpc.post(at(id, "answer-closed"), mapOf("entryId" to entryId, "answers" to answers, "text" to text))
    }

    /** default, acceptEdits, plan, auto, dontAsk, bypassPermissions. Answers the mode now in force. */
    suspend fun setPermissionMode(id: String, mode: String): String = rpc.post(at(id, "permission-mode"), mapOf("mode" to mode)).str("permissionMode") ?: mode

    suspend fun setModel(id: String, model: String): String = rpc.post(at(id, "model"), mapOf("model" to model)).str("model") ?: model

    // ─── Phase 3 (build spec 3, section 2). Each route is optional: an older server answers 404 or 405, which
    // ui.components.routeMissing reads as "This server does not support it"; check the capability first. ───

    /** The model, as [setModel], with whether it applies from the next turn (a turn is running). */
    suspend fun changeModel(id: String, model: String): ChatSettingChange {
        val o = rpc.post(at(id, "model"), mapOf("model" to model))
        return ChatSettingChange(o.str("model") ?: model, o.bool("nextTurn") == true)
    }

    /** The effort: low, medium, high, xhigh or max (capability [Caps.EFFORT]). Sent at once; mid-turn it applies from the next request. */
    suspend fun setEffort(id: String, effort: String): ChatSettingChange {
        val o = rpc.post(at(id, "effort"), mapOf("effort" to effort))
        return ChatSettingChange(o.str("effort") ?: effort, o.bool("nextTurn") == true)
    }

    /** Ultracode on or off (capability [Caps.ULTRACODE]). 409 "Not available on this model" where the model has none. */
    suspend fun setUltracode(id: String, on: Boolean): ChatSettingChange {
        val o = rpc.post(at(id, "ultracode"), mapOf("on" to on))
        return ChatSettingChange((o.bool("ultracode") ?: on).toString(), o.bool("nextTurn") == true)
    }

    /**
     * The chat's auto-compact window (capability [Caps.AUTOCOMPACT]): "auto" or
     * a size in tokens (100000 to 1000000). Without [live] (or on a server
     * without [Caps.AUTOCOMPACT_LIVE]) it is stored for the chat and answers
     * [ChatSettingChange.from] "next-start". With [live] (build spec 4, 2.4)
     * the server sends Claude Code's /autocompact to the chat: "now" with
     * Claude Code's reply in [ChatSettingChange.said], or "turn-end" while a
     * turn runs. It becomes Claude Code's setting for the chat's model; the
     * owner's only (403 "Only the owner can change this"), 409 when the
     * server's CLAUDE_CODE_AUTO_COMPACT_WINDOW wins.
     */
    suspend fun setAutocompact(id: String, window: String, live: Boolean = false): ChatSettingChange {
        val body = mapOf("window" to (window.toLongOrNull() ?: window), "live" to (if (live) true else null))
        val o = rpc.post(at(id, "autocompact"), body)
        return ChatSettingChange(autocompactOf(o["autocompact"]).ifEmpty { window }, false, o.str("from") ?: "next-start", o.str("said").orEmpty())
    }

    /**
     * Claude Code's saved auto-compact window for each of the plan's models
     * (capability [Caps.CLAUDE_AUTOCOMPACT]; the owner's only). A settings file
     * that is not valid JSON is an [ApiException] with the server's words.
     */
    suspend fun claudeAutocompact(): ClaudeAutocompact = ClaudeAutocompact.from(rpc.get(CLAUDE_AUTOCOMPACT))

    /** Save [value] ("auto" or a size's digits) as Claude Code's auto-compact window for the model [full]. Answers the list now. */
    suspend fun setClaudeAutocompact(full: String, value: String): ClaudeAutocompact =
        ClaudeAutocompact.from(rpc.post(CLAUDE_AUTOCOMPACT, mapOf("model" to full, "value" to (value.toLongOrNull() ?: value))))

    /** The chat's icon (capability [Caps.ICONS]): a ChatIcons name, or "" for none; [color] "" for the text's own. */
    suspend fun setIcon(id: String, name: String, color: String = "") { rpc.post(at(id, "icon"), mapOf("name" to name, "color" to color)) }

    /** The plan's models for the model menu (capability [Caps.MODELS]). */
    suspend fun models(): ChatModels = rpc.read(rpc.get("/api/chat-models"), null)

    /** The defaults for new chats (capability [Caps.DEFAULTS]; the owner's only, 403 for a collaborator). */
    suspend fun defaults(): ChatDefaults = defaultsOf(rpc.get(DEFAULTS))

    /** Change either default; null leaves it. [permissionMode] "" is Claude Code's own setting; [autocompact] "", "auto" or a size. Answers the record now. */
    suspend fun setDefaults(permissionMode: String? = null, autocompact: String? = null): ChatDefaults =
        defaultsOf(rpc.post(DEFAULTS, mapOf("permissionMode" to permissionMode, "autocompact" to autocompact?.let { it.toLongOrNull() ?: it })))

    private fun defaultsOf(o: JsonObject) = ChatDefaults(o.str("permissionMode").orEmpty(), autocompactOf(o["autocompact"]))

    /** The capabilities of build spec 3, section 2.1 (src/client-version.js). */
    object Caps {
        const val LAUNCH_BYPASS = "chat-launch-bypass"
        const val DEFAULTS = "chat-defaults"
        const val MODELS = "chat-models"
        const val EFFORT = "chat-effort"
        const val ULTRACODE = "chat-ultracode"
        const val AUTOCOMPACT = "chat-autocompact"
        /** Build spec 4, 2.1: the model menu's pick applies at once through /autocompact; context carries max, source, raisedFrom. */
        const val AUTOCOMPACT_LIVE = "chat-autocompact-live"
        /** Build spec 4, 2.1: GET and POST /api/claude-autocompact and the SSE event "claude-autocompact". */
        const val CLAUDE_AUTOCOMPACT = "claude-autocompact-settings"
        const val CONTEXT = "chat-context"
        const val WORKING_SINCE = "chat-working-since"
        const val WAITING_ON = "chat-waiting-on"
        const val TIMES = "chat-times"
        const val ICONS = "chat-icons"
        const val HOMEPOOL_IN_CHAT = "homepool-in-chat"
    }

    companion object {
        const val DEFAULTS = "/api/chat-defaults"
        const val CLAUDE_AUTOCOMPACT = "/api/claude-autocompact"
        /** The effort levels, in order (build spec 3, D12 names them Low, Medium, High, Extra high, Max). */
        val EFFORTS = listOf("low", "medium", "high", "xhigh", "max")
        /** The auto-compact sizes the menu offers after Auto (D13), in tokens; only those not over the model's window are shown. */
        val AUTOCOMPACT_SIZES = listOf(200_000L, 300_000L, 400_000L, 600_000L, 800_000L, 1_000_000L)
    }

    /** Put away finished agent bubbles: these, or all with [all]. */
    suspend fun dismissAgents(id: String, toolUseIds: List<String> = emptyList(), all: Boolean = false) {
        rpc.post(at(id, "dismiss-agents"), if (all) mapOf("all" to true) else mapOf("toolUseIds" to toolUseIds))
    }

    suspend fun dismissSuggestion(id: String) { rpc.post(at(id, "dismiss-suggestion")) }

    /** Close the chat's recap (capability "chat-recap"). */
    suspend fun dismissRecap(id: String) { rpc.post(at(id, "dismiss-recap")) }

    /**
     * Ask a question on the side (capability "chat-aside"): answered from the
     * conversation so far, without adding anything to it, even mid-turn.
     * Can take up to a minute. A refusal is an [ApiException] with the server's words.
     */
    suspend fun aside(id: String, question: String): String =
        rpc.post(at(id, "aside"), mapOf("question" to question), slow = true).str("answer") ?: throw ApiException(200, "No answer")

    /** Put the chats of a project in this order. */
    suspend fun reorder(project: String, order: List<String>) { rpc.post("/api/ui-sessions/reorder", mapOf("project" to project, "order" to order)) }

    /**
     * Upload a file for the composer (POST /api/attachments/upload). Streams
     * the file as base64; [progress] gets bytes of the file sent. Put the
     * answer's [Attachment.path] into the message text.
     */
    suspend fun attach(project: String, name: String, size: Long, progress: Progress? = null, open: () -> InputStream): Attachment =
        rpc.read(rpc.call("POST", "/api/attachments/upload", upload = Uploads.base64Json(mapOf("project" to project, "name" to name), size, open), progress = progress), null)

    // ─── Messages scheduled for later (the composer's clock) ───

    /** The scheduled messages of [project]; with [chat], only that chat's and the project's own (an older server lists them all). */
    suspend fun scheduled(project: String, chat: String = ""): ChatSchedule = rpc.read(rpc.get("/api/chat-schedule", mapOf("project" to project, "chat" to chat.ifEmpty { null })), null)

    /**
     * Schedule a message for [project]. [trigger]: "time" (with [at], ISO),
     * "turn-end", or "limit-reset". [chat] the chat that sends it (a server
     * that keeps scheduled messages per chat files it under that chat; an older
     * one takes it for the project, as before). Empty for the project's own.
     */
    suspend fun schedule(project: String, text: String, trigger: String, at: String? = null, chat: String = ""): ChatScheduleItem =
        rpc.read(rpc.post("/api/chat-schedule", mapOf("project" to project, "text" to text, "trigger" to mapOf("type" to trigger, "at" to at).filterValues { it != null }, "chat" to chat.ifEmpty { null }).filterValues { it != null }), "item")

    suspend fun unschedule(itemId: String) { rpc.delete("/api/chat-schedule/${seg(itemId)}") }
}

/** Terminals (Claude or a shell in a PTY). Output and input go over the socket ([CrundiClient.terminal]). */
class TerminalsApi internal constructor(private val rpc: Rpc) {
    private fun at(id: String, action: String) = "/api/terminals/${seg(id)}/$action"

    /**
     * Open a terminal. [shell] true for a plain shell, otherwise Claude
     * ([sessionMode] continue/new/resume, [model], [skipPermissions]).
     * [where]: null for this server, "worker:<id>" for a PC (a shell there runs in the project's folder on that PC).
     */
    suspend fun create(project: String, shell: Boolean = false, cols: Int = 80, rows: Int = 30, title: String? = null, command: String? = null, sessionMode: String? = null, resumeId: String? = null, model: String? = null, skipPermissions: Boolean? = null, where: String? = null): Created =
        rpc.read(rpc.post("/api/terminals/create", mapOf(
            "project" to project, "shell" to shell, "cols" to cols, "rows" to rows, "title" to title, "command" to command,
            "sessionMode" to sessionMode, "resumeId" to resumeId, "model" to model, "skipPermissions" to skipPermissions,
            "where" to where?.takeIf { it.isNotEmpty() },
        )), null)

    suspend fun close(id: String) { rpc.post(at(id, "close")) }
    suspend fun resize(id: String, cols: Int, rows: Int) { rpc.post(at(id, "resize"), mapOf("cols" to cols, "rows" to rows)) }
    /** A rename by the person: the title is theirs from then on (the server holds it against Claude's automatic titles). */
    suspend fun rename(id: String, title: String): String = rpc.post(at(id, "rename"), mapOf("title" to title)).str("title") ?: title
    /** "Let Claude name it" (capability "title-by"): the person gives the title back. */
    suspend fun autoTitle(id: String): mv.obitech.crundi.api.model.AutoTitle = rpc.read(rpc.post(at(id, "auto-title")), null)
    suspend fun reorder(project: String, order: List<String>) { rpc.post("/api/terminals/reorder", mapOf("project" to project, "order" to order)) }
    /** The terminal's icon (capability "chat-icons"), as [ChatsApi.setIcon]. */
    suspend fun setIcon(id: String, name: String, color: String = "") { rpc.post(at(id, "icon"), mapOf("name" to name, "color" to color)) }

    // ─── Parked panes (a chat or terminal put away, kept to resume) ───
    private fun pane(id: String, action: String) = "/api/panes/${seg(id)}/$action"

    /** What a parked pane last showed: [PanePreview.screen] for a terminal, messages for a chat. */
    suspend fun preview(id: String): PanePreview {
        val o = rpc.get(pane(id, "preview"))
        return PanePreview(o.str("kind") ?: "", o.str("screen") ?: "", (o["messages"] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { (it as? JsonObject)?.let(mv.obitech.crundi.api.model.ChatEntry::from) }.orEmpty())
    }
    /** Bring a parked pane back. [mode]: resume, compact, new. Answers the new id. */
    suspend fun resume(id: String, mode: String = "resume"): String = rpc.post(pane(id, "resume"), mapOf("mode" to mode)).str("id") ?: id
    /** Put a chat or terminal away to resume later. */
    suspend fun park(id: String) { rpc.post(pane(id, "park")) }
    suspend fun discard(id: String) { rpc.post(pane(id, "discard")) }
}

data class PanePreview(val kind: String, val screen: String, val messages: List<mv.obitech.crundi.api.model.ChatEntry>)
