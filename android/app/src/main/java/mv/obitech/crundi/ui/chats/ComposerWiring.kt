package mv.obitech.crundi.ui.chats

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.content.SharedPreferences
import android.net.Uri
import android.text.format.DateFormat
import androidx.activity.compose.ManagedActivityResultLauncher
import java.io.FileNotFoundException
import java.time.Instant
import java.util.Calendar
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mv.obitech.crundi.Pickers
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.model.ChatScheduleItem
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.ChatSuggestion
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.PendingInjection
import mv.obitech.crundi.api.model.SendResult
import mv.obitech.crundi.ui.components.errorOrUnsupported
import mv.obitech.crundi.ui.components.errorText

/**
 * The composer's half of a chat's actions: the box, Send and Stop, uploads
 * and their alert line (UploadAlert), voice, Send later and the scheduled
 * rows, the queue, the suggestion, the permission mode (and "Use as default
 * for new chats"), the model, effort, Ultracode and auto-compact. Moved
 * out of ChatRouteAt (Chat.kt) as it was, so the composer's files are one
 * person's (build spec 3, section 5.1: AC); the route builds one each time it
 * is drawn, as it built the actions object before, and its ChatActions
 * delegates these to it.
 *
 * What it reads and changes is the route's: [ui] is the route's state (every
 * change of the box's text kept as it is made, [DraftKept]), and the rest are
 * the route's values and helpers of the same name.
 */
internal class ComposerWiring(
    state: DraftKept,
    private val ctx: Context,
    private val api: CrundiClient,
    private val scope: CoroutineScope,
    private val chatId: String,
    private val project: String,
    /** The chat as the stream has it at the moment of reading (the route's `chat` is a live State). */
    private val chatNow: () -> ChatState,
    private val view: ChatUi,
    private val prefs: SharedPreferences,
    private val voiceSession: ChatVoiceSession,
    private val askMic: ManagedActivityResultLauncher<String, Boolean>,
    private val micAllowedNow: () -> Boolean,
    private val paneRowNowOf: () -> Pane?,
    private val wakeChatOf: (String, String?, Boolean) -> Unit,
    private val actOf: (String?, suspend () -> Unit) -> Job,
    private val loadScheduleOf: suspend () -> Unit,
    private val askAsideOf: (String) -> Unit,
) : ComposerActions, ScheduleActions {
    private companion object {
        /** Each upload's own id (two files may share a name). */
        var nextUpload = 1L
    }

    private var ui by state
    private val chat: ChatState get() = chatNow()

    /** Opens the file picker (the route's launcher, made after this). */
    var picker: ManagedActivityResultLauncher<String, List<@JvmSuppressWildcards Uri>>? = null

    private fun micAllowed() = micAllowedNow()
    private fun paneRowNow() = paneRowNowOf()
    private fun wakeChat(mode: String, text: String?, known: Boolean) = wakeChatOf(mode, text, known)
    private fun act(entry: String? = null, block: suspend () -> Unit) = actOf(entry, block)
    private suspend fun loadSchedule() = loadScheduleOf()
    private fun askAside(question: String) = askAsideOf(question)

    /** The schedule's routes with this chat named (ChatSchedule.kt). */

    private fun composer(f: (ComposerUi) -> ComposerUi) { ui = ui.copy(composer = f(ui.composer)) }

    // Uploads attachments (picked, or pasted from the keyboard) and puts their paths in the draft.
    // A failure is the alert line's one line (UploadWords), with the file kept for Retry (3.3.6, U1 to U3).
    val uploadUris: (List<Uri>) -> Unit = uploadUris@{ uris ->
        if (uris.isEmpty()) return@uploadUris
        scope.launch {
            for (u in uris) {
                val (name, size) = withContext(Dispatchers.IO) { nameAndSize(ctx, u) }
                if (project.isEmpty()) {
                    ui = UploadAlert.noProject(ui, name)
                    continue
                }
                val id = nextUpload++
                ui = ui.copy(uploads = ui.uploads + UploadUi(name, 0f, id))
                try {
                    val att = api.chats.attach(project, name, size, progress = { sent, total ->
                        val f = if (total > 0) sent.toFloat() / total else 0f
                        ui = ui.copy(uploads = ui.uploads.map { if (it.id == id) it.copy(fraction = f) else it })
                    }) { ctx.contentResolver.openInputStream(u) ?: throw FileNotFoundException(name) }
                    ui = UploadAlert.cleared(ui).copy(draft = ui.draft.trimEnd() + (if (ui.draft.isBlank()) "" else " ") + att.path + " ")
                } catch (e: Exception) {
                    ui = UploadAlert.failed(ui, name, e, u)
                }
                ui = ui.copy(uploads = ui.uploads.filter { it.id != id })
            }
        }
    }

    /**
     * A message to the chat, the way Send sends one: [fromBox] when it is the
     * box's text (cleared now, put back if it does not go); a spoken one
     * (ChatVoice) leaves the box alone, and if it does not go it is put in
     * the box, so nothing said is lost.
     */
    fun sendText(text: String, fromBox: Boolean) {
        if (text.isEmpty() || ui.waking != null) { if (!fromBox && text.isNotEmpty()) ui = ui.copy(draft = (ui.draft.trimEnd() + "\n" + text).trim()); return }
        // Asleep: wake it, then send. The text stays in the box meanwhile.
        if (ChatSleep.asleep(paneRowNow())) {
            // Spoken: in the box meanwhile when it is empty (cleared once it has gone), else it goes as it is.
            if (!fromBox && ui.draft.isBlank()) ui = ui.copy(draft = text)
            wakeChat("resume", text, known = true); return
        }
        val wasBusy = ui.copy(chat = chat).busy
        // Taken before the send: Claude can read it before the send has even answered.
        val seenBefore = chat.messages.filter { it.kind == "user" && it.text.trim() == text.trim() }.mapTo(HashSet()) { it.id }
        // The recap goes as a message does (the server clears it too, and says so a moment later).
        ui = ui.copy(draft = if (fromBox) "" else ui.draft, stopArmed = false, sentSeq = ui.sentSeq + 1, retiredSuggestion = chat.suggestion?.let { it.uuid.ifEmpty { it.text } } ?: ui.retiredSuggestion, retiredRecap = chat.recap?.key ?: ui.retiredRecap)
        // A scheduled message being edited goes now: the edit ends (the kept draft comes back), and its old copy is cancelled once this has gone, never sent twice.
        val replaced = if (fromBox) ui.composer.editing else null
        if (replaced != null) ui = ScheduledEdit.end(ui)
        scope.launch {
            try {
                val r = api.chats.send(chatId, text)
                if (replaced != null) { runCatching { api.chats.unschedule(replaced.id) }; loadSchedule(); loadMine() }
                // A message that went clears the alert line (3.3.6).
                if (ui.error != null || ui.composer.failed != null) ui = UploadAlert.cleared(ui)
                // A typed /autocompact the server ran itself (r.command) is no message: no "Sending" row; its notice comes by the stream.
                if (r.waits(wasBusy)) ui = ui.copy(
                    localPending = ui.localPending + PendingInjection(text, r.uuid, if (r.uuid.isNotEmpty()) "queued" else "sent"),
                    localSentAt = ui.localSentAt + (text to seenBefore),
                )
                // Typed during a turn, the server holds it (F73): the held row, and the model row's held size with
                // "From the end of this turn", both until the command's meta comes or the chat exits.
                if (r.held) composer { HeldCommand.held(it, r, text, chat.autocompactSeq) }
            } catch (e: Exception) {
                // Back in the box, before whatever is there now (a draft the edit kept aside, words typed meanwhile); a spoken one after it.
                ui = ui.copy(draft = if (fromBox) (text + "\n" + ui.draft.trim()).trim() else (ui.draft.trimEnd() + "\n" + text).trim())
                // Put to sleep a moment ago (the state has not said so yet), or
                // gone: never the server's raw "No session". Wake it and try again.
                val refused = HeldCommand.refusal(e)
                // A refused command (a typed /autocompact the chat's Claude Code cannot take, F74): the server's words as they are.
                if (refused != null) ui = ui.copy(error = refused)
                else if (ChatSleep.noSession(e)) wakeChat("resume", text, known = ChatSleep.asleep(paneRowNow()))
                else ui = ui.copy(error = "The message did not go: " + errorText(e))
            }
        }
    }

    override fun pasteImages(uris: List<Uri>) = uploadUris(uris)

    override fun draft(text: String) { ui = ScheduledEdit.typed(ui, text) }

    override fun send() {
        val text = ui.draft.trim()
        if (text.isEmpty() || ui.waking != null) return
        // "/btw ..." is a question on the side, as in Claude Code, not a message (a server without them gets it as typed).
        ChatAside.question(text, view.asideOk)?.let { q ->
            ui = ui.copy(draft = "")
            if (q.isEmpty()) ui = ui.copy(sheet = ChatSheet.Aside()) else askAside(q)
            return
        }
        sendText(text, fromBox = true)
    }

    override fun voicePress() { if (micAllowed()) voiceSession.press() else askMic.launch(android.Manifest.permission.RECORD_AUDIO) }

    override fun voiceHold() = voiceSession.hold()

    // A tap on the mic in voice mode with nothing heard yet sends what is typed, if anything.
    override fun voiceRelease(heldMs: Long, overCancel: Boolean) { if (!voiceSession.release(heldMs, overCancel) && ui.draft.isNotBlank()) send() }

    override fun voiceDrag(progress: Float) = voiceSession.drag(progress)

    override fun voiceSendNow() { if (!voiceSession.sendNow() && ui.draft.isNotBlank()) send() }

    override fun voiceCancel() = voiceSession.cancel()

    override fun voiceOff() = voiceSession.stop()

    override fun voiceSwitch(yes: Boolean) = voiceSession.switchAnswer(yes)

    // Done (O9): listening stops, and what was heard stays in the box to edit; nothing is sent.
    override fun voiceDone() {
        val words = voiceSession.ui.value.transcript.trim()
        voiceSession.stop()
        if (words.isNotEmpty()) ui = ui.copy(draft = (ui.draft.trimEnd() + (if (ui.draft.isBlank()) "" else " ") + words))
    }

    override fun voiceToggle() { if (micAllowed()) voiceSession.toggle() else askMic.launch(android.Manifest.permission.RECORD_AUDIO) }

    override fun stop() {
        if (!ui.stopArmed) {
            ui = ui.copy(stopArmed = true)
            scope.launch { delay(3000); ui = ui.copy(stopArmed = false) }
            return
        }
        stopNow()
    }

    fun stopNow() {
        ui = ui.copy(stopArmed = false)
        act { api.chats.stop(chatId) }
    }

    override fun attach() { Pickers.active = true; picker?.launch("*/*") }

    override fun toggleEnter() {
        val sends = !ui.enterSends
        prefs.edit().putString("enter", if (sends) "send" else "newline").apply()
        ui = ui.copy(enterSends = sends)
    }

    // ─── The project's Scheduled messages (the "…" menu), and this chat's rows ───

    override fun schedule() {
        ui = ui.copy(schedule = ui.schedule.copy(open = true))
        scope.launch {
            loadSchedule()
            if (project.isNotEmpty()) runCatching { api.chats.scheduled(project).items.map(::Scheduled) }.onSuccess { all -> composer { it.copy(all = all) } }
        }
    }

    override fun scheduleClose() { ui = ui.copy(schedule = ui.schedule.copy(open = false), composer = ui.composer.copy(all = null)) }

    override fun scheduleCancel(item: ChatScheduleItem) {
        ui = ui.copy(
            schedule = ui.schedule.copy(items = ui.schedule.items.filter { it.id != item.id }),
            composer = ui.composer.copy(mine = ui.composer.mine.filter { it.item.id != item.id }, all = ui.composer.all?.filter { it.item.id != item.id }),
        )
        scope.launch {
            try { api.chats.unschedule(item.id) } catch (e: Exception) { ui = ui.copy(error = "Could not cancel it: " + errorText(e)) }
            loadSchedule()
            loadMine()
        }
    }

    /** This chat's waiting messages, for the rows above the box. */
    private suspend fun loadMine() {
        if (project.isEmpty()) return
        // This chat's (and the project's own, which any of its chats sends): GET ?chat=.
        runCatching { api.chats.scheduled(project, chat = chatId).items.map(::Scheduled) }.onSuccess { mine -> if (mine != ui.composer.mine) composer { it.copy(mine = mine) } }
    }

    override fun editScheduled(item: ChatScheduleItem) { ui = ScheduledEdit.start(ui, item) }

    override fun sendLater(choice: SendLaterChoice) {
        val text = ui.draft.trim()
        if (text.isEmpty()) return
        // Taken now: another edit may begin before a picked time comes back.
        val replaced = ui.composer.editing
        when (choice) {
            SendLaterChoice.Pick -> pickTime { at -> scheduleNow(text, "time", at, replaced) }
            SendLaterChoice.TurnEnd -> scheduleNow(text, "turn-end", null, replaced)
            SendLaterChoice.LimitReset -> scheduleNow(text, "limit-reset", null, replaced)
            else -> scheduleNow(text, "time", SendLater.at(choice, System.currentTimeMillis()), replaced)
        }
    }

    /** The date, then the time (the phone's own pickers), from half an hour ahead. */
    private fun pickTime(onPicked: (Long) -> Unit) {
        val cal = Calendar.getInstance().apply { timeInMillis = System.currentTimeMillis() + 30 * 60_000L }
        DatePickerDialog(ctx, { _, y, m, day ->
            TimePickerDialog(ctx, { _, h, min ->
                val at = Calendar.getInstance().apply { set(y, m, day, h, min, 0); set(Calendar.MILLISECOND, 0) }.timeInMillis
                if (at <= System.currentTimeMillis()) ui = ui.copy(error = "Pick a time that has not passed yet.") else onPicked(at)
            }, cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE), DateFormat.is24HourFormat(ctx)).show()
        }, cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH)).apply {
            datePicker.minDate = System.currentTimeMillis() - 60_000
        }.show()
    }

    /** Schedules [text] for this chat; the box it came from is cleared, and an edited message's old copy cancelled. */
    private fun scheduleNow(text: String, trigger: String, at: Long?, replaced: ChatScheduleItem?) {
        if (project.isEmpty()) { ui = ui.copy(error = "This chat has no project to schedule for."); return }
        scope.launch {
            try {
                api.chats.schedule(project, text, trigger, at?.let { Instant.ofEpochMilli(it).toString() }, chat = chatId)
                if (ui.draft.trim() == text) ui = ui.copy(draft = "")
                // The edit this replaced is over (unless another began meanwhile); its old copy goes.
                if (replaced != null && ui.composer.editing == replaced) ui = ScheduledEdit.end(ui)
                if (replaced != null) runCatching { api.chats.unschedule(replaced.id) }
                ui = ui.copy(notice = "Scheduled " + when (trigger) {
                    "turn-end" -> "for when this turn ends"
                    "limit-reset" -> "for when the usage limit resets"
                    else -> "for " + SendLater.whenWords(ChatScheduleItem("", trigger = mv.obitech.crundi.api.model.ChatTrigger("time", Instant.ofEpochMilli(at ?: 0).toString())), System.currentTimeMillis())
                })
                loadSchedule()
                loadMine()
            } catch (e: Exception) {
                ui = ui.copy(error = "Could not schedule that: " + errorText(e))
            }
        }
    }

    // ─── The menus (3.4 to 3.6) ───

    override fun composerStart(caps: Set<String>, owner: Boolean) {
        this.caps = caps
        scope.launch {
            if (ChatsApi.Caps.MODELS in caps && ui.composer.models == null) runCatching { api.chats.models() }.onSuccess { m -> composer { it.copy(models = m.models) } }
            if (ChatsApi.Caps.DEFAULTS in caps && owner && ui.composer.defaults == null) loadDefaults()
            loadMine()
        }
    }

    private suspend fun loadDefaults() { runCatching { api.chats.defaults() }.onSuccess { d -> composer { it.copy(defaults = d) } } }

    override fun composerMenu(menu: ComposerMenu?) {
        // Closing Send later does not end an edit: it lasts while the box holds the message (ScheduledEdit).
        composer { it.copy(menu = menu) }
        // The defaults may have changed on another client: read again as the menu opens.
        if (menu == ComposerMenu.Mode && ui.composer.defaults != null) scope.launch { loadDefaults() }
    }

    override fun permissionMode(mode: String) { act { api.chats.setPermissionMode(chatId, mode) } }

    override fun useModeAsDefault() {
        val mode = chat.permissionMode.ifEmpty { if (chat.skipPermissions) "bypassPermissions" else "default" }
        scope.launch {
            try {
                val d = api.chats.setDefaults(permissionMode = mode)
                ui = ui.copy(composer = ui.composer.copy(defaults = d), notice = defaultModeWords(d.permissionMode))
            } catch (e: Exception) { ui = ui.copy(error = errorOrUnsupported(e)) }
        }
    }

    override fun chooseModel(id: String) {
        act {
            val r = api.chats.changeModel(chatId, id)
            if (r.nextTurn) ui = ui.copy(notice = "The model changes from the next turn")
        }
    }

    override fun chooseEffort(level: String) {
        act {
            val r = api.chats.setEffort(chatId, level)
            if (r.nextTurn) ui = ui.copy(notice = ModelWords.effort(r.value) + " effort from the next turn")
        }
    }

    override fun chooseUltracode(on: Boolean) {
        act {
            val r = api.chats.setUltracode(chatId, on)
            if (r.nextTurn) ui = ui.copy(notice = "Ultracode " + (if (on) "on" else "off") + " from the next turn")
        }
    }

    /** The server's capabilities as the composer last started with them (composerStart). */
    private var caps: Set<String> = emptySet()

    // Build spec 4, 3.5 and D4: on a server with "chat-autocompact-live" the pick goes at once through Claude Code's
    // /autocompact (its reply is the notice; the notice row arrives in the log), or is held until the turn ends, the
    // row saying "From the end of this turn" until the chat's next meta. An older server stores it for the next start.
    override fun chooseAutocompact(window: String) {
        val live = ChatsApi.Caps.AUTOCOMPACT_LIVE in caps
        act {
            val r = api.chats.setAutocompact(chatId, window, live = live)
            if (r.from == "turn-end") composer { it.copy(pendingAutocompact = r.value, pendingAutocompactSeq = chat.autocompactSeq) }
            ui = ui.copy(notice = AutocompactWords.answered(r))
        }
    }

    override fun uploadRetry() {
        val (next, uri) = UploadAlert.retry(ui)
        if (uri == null) return
        ui = next
        uploadUris(listOf(uri))
    }

    override fun alertDismiss() { ui = UploadAlert.cleared(ui) }

    override fun modeSheet() = composerMenu(ComposerMenu.Mode)

    override fun modelSheet() = composerMenu(ComposerMenu.Model)

    override fun agents() { ui = ui.copy(sheet = ChatSheet.Agents("agent")) }

    override fun tasks() { ui = ui.copy(sheet = ChatSheet.Agents("task")) }

    override fun recall(p: PendingInjection) {
        act {
            if (api.chats.recall(chatId, p.uuid)) ui = ui.copy(draft = (p.text + if (ui.draft.isBlank()) "" else "\n" + ui.draft), localPending = ui.localPending.filter { it.uuid != p.uuid })
            else ui = ui.copy(notice = "Claude already has it")
        }
    }

    // A tap sends it as written (the web's sendSuggestion), whatever is in the box.
    override fun useSuggestion(s: ChatSuggestion) {
        val text = s.text.trim()
        if (text.isEmpty() || view.busy) return
        ui = ui.copy(retiredSuggestion = s.uuid.ifEmpty { s.text }, sentSeq = ui.sentSeq + 1, retiredRecap = chat.recap?.key ?: ui.retiredRecap)
        scope.launch {
            try { api.chats.send(chatId, text) } catch (e: Exception) {
                ui = ui.copy(draft = text)
                if (ChatSleep.noSession(e)) wakeChat("resume", text, known = ChatSleep.asleep(paneRowNow()))
                else ui = ui.copy(error = "The message did not go: " + errorText(e))
            }
        }
    }

    override fun dismissSuggestion() { act { api.chats.dismissSuggestion(chatId) } }

    fun setMode(mode: String) { act { api.chats.setPermissionMode(chatId, mode) } }

    fun setModel(model: String) { act { api.chats.setModel(chatId, model) } }
}

/**
 * Editing a scheduled message (F33, F81), as the web's editScheduled and
 * endSchedEdit: Edit puts its text in the box on its own, with what was
 * there kept aside, and opens Send later. The edit lasts while the box
 * holds it, menu open or not: Send later says it replaces the message being
 * edited, a plain Send sends it now and cancels the old copy, and emptying
 * the box drops the edit (the old copy stays). The kept draft comes back
 * once the edit is over and the box is empty. Never sent twice, never
 * replaced unannounced.
 */
internal object ScheduledEdit {
    /** Edit: [item]'s text alone in the box, the draft kept aside (the first edit's, when one is already going), Send later open. */
    fun start(ui: ChatUi, item: ChatScheduleItem): ChatUi {
        val cur = ui.draft.trimEnd()
        val keep = if (ui.composer.editing != null) ui.composer.editDraft else if (cur != item.text) cur else ""
        return ui.copy(draft = item.text, composer = ui.composer.copy(editing = item, editDraft = keep, menu = ComposerMenu.SendLater))
    }

    /** The box's text changed: emptied while editing, the edit is over. */
    fun typed(ui: ChatUi, text: String): ChatUi {
        val next = ui.copy(draft = text)
        return if (next.composer.editing != null && text.isBlank()) end(next) else next
    }

    /** The edit is over (sent, scheduled or emptied): the kept draft comes back if the box is empty. */
    fun end(ui: ChatUi): ChatUi {
        val kept = ui.composer.editDraft
        return ui.copy(
            draft = if (kept.isNotEmpty() && ui.draft.isBlank()) kept else ui.draft,
            composer = ui.composer.copy(editing = null, editDraft = ""),
        )
    }
}

/** A typed /autocompact the server held or refused (build spec 4, 2.4; F73, F74): what the composer keeps of it. */
internal object HeldCommand {
    /** The composer once the server holds [r] for the turn's end: its row ([typed] as sent when the answer has no text) and the row's held size. */
    fun held(c: ComposerUi, r: SendResult, typed: String, seq: Int): ComposerUi {
        val v = r.heldValue
        val held = c.copy(held = r.text.ifEmpty { typed }, heldSeq = seq)
        return if (v.isEmpty()) held else held.copy(pendingAutocompact = v, pendingAutocompactSeq = seq)
    }

    /** A refused command's own words ({ ok:false, error, command }), shown as they are; null for any other failure (an older server sends no command). */
    fun refusal(e: Throwable): String? {
        val body = (e as? mv.obitech.crundi.api.ApiException)?.body ?: return null
        val cmd = (body["command"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content.orEmpty()
        if (cmd.isEmpty()) return null
        return e.message.trim().ifEmpty { null }
    }
}
