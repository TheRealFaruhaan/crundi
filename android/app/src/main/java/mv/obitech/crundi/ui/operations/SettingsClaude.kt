package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.api.model.ClaudeAutocompact
import mv.obitech.crundi.api.model.ClaudeAutocompactModel
import mv.obitech.crundi.api.model.Project
import mv.obitech.crundi.api.model.ServerSettings
import mv.obitech.crundi.api.model.SettingsChange
import mv.obitech.crundi.ui.chats.ALL_MODES
import mv.obitech.crundi.ui.chats.ModelWords
import mv.obitech.crundi.ui.chats.permMode
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.routeMissing
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsContext
import mv.obitech.crundi.ui.ds.DsFieldNote
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices

// ─── Claude › New chats ───

/**
 * Claude › New chats: the mode new chats start in (/api/chat-defaults), and when Claude Code compacts. [supported]: the
 * server has "chat-defaults"; [owner]: not a collaborator (they are the owner's); [defaults] once loaded; [missing]:
 * the server answered the route with 404 or 405 (an older one); [failed]: the load failed otherwise, said with Retry.
 */
data class SettingsChats(
    val supported: Boolean = false,
    val owner: Boolean = true,
    val defaults: ChatDefaults? = null,
    val missing: Boolean = false,
    val failed: Boolean = false,
    /** Why the last load failed, in words. */
    val reason: String = ErrorWords.UNKNOWN,
    /** The server has "claude-autocompact-settings": Auto-compact is Claude Code's own setting, one per model. */
    val claudeSupported: Boolean = false,
    /** GET /api/claude-autocompact once loaded. */
    val claude: ClaudeAutocompact? = null,
    /** How its load ended: null while it runs (or done), "missing" (404 or 405: the older row stays), "failed" (Retry), "invalid" (the settings file is not valid JSON). */
    val claudeLoad: String? = null,
) {
    /** Why the mode (and an older server's Auto-compact) cannot be changed, or null. */
    val unavailable: String? get() = when {
        !supported || missing -> ChatsSettingsWords.NOT_SUPPORTED
        !owner -> ChatsSettingsWords.OWNER
        else -> null
    }

    /** Auto-compact is the per-model list of Claude Code's own setting (not the older default for new chats). */
    val perModel: Boolean get() = claudeSupported && claudeLoad != "missing"

    /** Why the per-model sizes cannot be changed, or null. */
    val claudeUnavailable: String? get() = when {
        !owner -> ChatsSettingsWords.OWNER
        claudeLoad == "invalid" -> ChatsSettingsWords.INVALID
        claude?.env != null -> ChatsSettingsWords.ENV
        else -> null
    }
}

/** The web's words (crundi-settings.js, New chats), its typographic apostrophe included. */
object ChatsSettingsWords {
    const val MODE = "Permission mode"
    const val MODE_DESC = "A chat can still change its own in its mode menu."
    const val COMPACT = "Auto-compact"
    const val COMPACT_DESC = "How full the context gets before Claude Code compacts it, from the chat’s next start."
    const val CLAUDE_NOTE = "How full the context gets before Claude Code compacts it. Kept in Claude Code’s own settings: every chat and terminal of that model uses it, and a running chat can change it at once in its model menu."
    const val NOT_SUPPORTED = "This server does not support it"
    const val OWNER = "Only the owner can set this"
    const val ENV = "Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW"
    const val INVALID = "Claude Code’s settings file is not valid JSON. Fix it on the server first."
    const val OWN = "Claude Code’s own setting"

    /** A model's sizes: Auto, then the sizes (the server's list when it gives one) not over its window, its own size put in its place. */
    fun sizes(m: ClaudeAutocompactModel, offered: List<Long>): List<Long> {
        val all = offered.ifEmpty { ChatsApi.AUTOCOMPACT_SIZES }.filter { m.window <= 0 || it <= m.window }
        val n = m.value.toLongOrNull()?.takeIf { it > 0 } ?: return all
        return if (n in all) all else (all + n).sorted()
    }

    /** The word after a change: "Opus 5.5: auto-compact at 400k", "Opus 5.5: auto-compact Auto". */
    fun saved(name: String, value: String): String {
        val n = value.toLongOrNull()?.takeIf { it > 0 }
        return "$name: auto-compact " + if (n != null) "at " + DsContext.size(n) else "Auto"
    }

    /** How a load of /api/claude-autocompact ended in an error: "missing", "invalid" or "failed". */
    fun loadError(e: Throwable): String = when {
        routeMissing(e) -> "missing"
        e.message.orEmpty().contains("not valid JSON", ignoreCase = true) -> "invalid"
        else -> "failed"
    }
}

/** The modes a new chat can start in: Claude Code's own setting (""), then the six. */
val NEW_CHAT_MODES: List<Pair<String, String>> = listOf("" to "Claude Code’s") + ALL_MODES.map { it.key to it.name }

@Composable
fun ChatsRoute() {
    val app = LocalAppServices.current
    val nav = LocalNavigator.current
    val scope = rememberCoroutineScope()
    val actions = rememberActions()
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val role by app.api.events.state.collectAsStateWithLifecycle(initialValue = app.api.events.lastState)
    val owner = role?.role != "collaborator"
    val defaultsOk = ChatsApi.Caps.DEFAULTS in shell.capabilities
    var defaults by remember { mutableStateOf<ChatDefaults?>(null) }
    // How the last load ended: null while it runs (or before), "missing" for a 404 or 405, "failed" for anything else.
    var load by remember { mutableStateOf<String?>(null) }
    var reason by remember { mutableStateOf(ErrorWords.UNKNOWN) }
    var seq by remember { mutableIntStateOf(0) }
    LaunchedEffect(defaultsOk, owner, seq) {
        if (!defaultsOk || !owner) return@LaunchedEffect
        load = null
        try { defaults = app.api.chats.defaults() } catch (e: ApiException) { reason = errorText(e); load = if (routeMissing(e)) "missing" else "failed" }
    }
    // Claude Code's own setting per model, on a server that has it; read again when another client changes it.
    val claudeOk = ChatsApi.Caps.CLAUDE_AUTOCOMPACT in shell.capabilities
    var claude by remember { mutableStateOf<ClaudeAutocompact?>(null) }
    var claudeLoad by remember { mutableStateOf<String?>(null) }
    suspend fun readClaude() { try { claude = app.api.chats.claudeAutocompact(); claudeLoad = null } catch (e: ApiException) { reason = errorText(e); claudeLoad = ChatsSettingsWords.loadError(e) } }
    LaunchedEffect(claudeOk, owner, seq) { if (claudeOk && owner) { claudeLoad = null; readClaude() } }
    LaunchedEffect(claudeOk, owner) { if (claudeOk && owner) app.api.events.changes("claude-autocompact").collect { readClaude() } }
    fun saveDefaults(mode: String?, autocompact: String?, done: String) = actions.run("defaults", done) { defaults = app.api.chats.setDefaults(permissionMode = mode, autocompact = autocompact) }
    ChatsScreen(
        SettingsChats(defaultsOk, owner, defaults, missing = load == "missing", failed = load == "failed", reason = reason, claudeSupported = claudeOk, claude = claude, claudeLoad = claudeLoad),
        note = actions.note, onCloseNote = actions::clear, onBack = { nav.back() },
        onMode = { m -> saveDefaults(m, null, if (m.isEmpty()) "New chats start with ${ChatsSettingsWords.OWN}" else "New chats start in ${permMode(m).name}") },
        onAutocompact = { v -> saveDefaults(null, v, "New chats: auto-compact " + ModelWords.autocompact(v)) },
        onRetry = { seq++ },
        onClaude = { m, value ->
            scope.launch {
                try {
                    claude = app.api.chats.setClaudeAutocompact(m.full, value)
                    actions.note = Actions.Note(ChatsSettingsWords.saved(claudeName(m), value), false)
                } catch (e: Exception) {
                    actions.note = Actions.Note(if (ChatsSettingsWords.loadError(e) == "invalid") ChatsSettingsWords.INVALID else errorOrUnsupported(e), true)
                }
            }
        },
    )
}

private fun claudeName(m: ClaudeAutocompactModel) = m.name.ifEmpty { ModelWords.pretty(m.full) }

@Composable
fun ChatsScreen(
    c: SettingsChats, note: Actions.Note? = null, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {}, onMode: (String) -> Unit = {}, onAutocompact: (String) -> Unit = {},
    onRetry: () -> Unit = {}, onClaude: (ClaudeAutocompactModel, String) -> Unit = { _, _ -> },
) = SettingsPageFrame(SettingsPage.Chats, note, onCloseNote, onBack) {
    val why = c.unavailable
    val d = c.defaults
    if (why == null && c.failed) { SettingsFailed(notLoaded("the settings for new chats", c.reason), onRetry); return@SettingsPageFrame }
    if (why == null && d == null) { DsLoading(); return@SettingsPageFrame }
    SettingsColumn {
        SettingsCard {
            DsSettingRow(ChatsSettingsWords.MODE, desc = why ?: ChatsSettingsWords.MODE_DESC, enabled = why == null) {
                DsSelect(
                    d?.permissionMode.orEmpty(),
                    NEW_CHAT_MODES.map { (key, name) -> DsOption(key, name, if (key.isEmpty()) "As its permissions.defaultMode says" else permMode(key).desc) },
                    onMode, Modifier.fillMaxWidth(), label = ChatsSettingsWords.MODE, height = dsFieldHeight(),
                )
            }
            if (!c.perModel) DsSettingRow(ChatsSettingsWords.COMPACT, desc = why ?: ChatsSettingsWords.COMPACT_DESC, enabled = why == null) {
                DsSelect(
                    d?.autocompact?.takeIf { it.isNotEmpty() } ?: "auto", listOf(DsOption("auto", "Auto")) + ChatsApi.AUTOCOMPACT_SIZES.map { DsOption(it.toString(), DsContext.size(it)) },
                    onAutocompact, Modifier.fillMaxWidth(), label = ChatsSettingsWords.COMPACT, height = dsFieldHeight(),
                )
            }
        }
        if (c.perModel) SettingsPart(ChatsSettingsWords.COMPACT, note = ChatsSettingsWords.CLAUDE_NOTE) {
            val cl = c.claude
            val off = c.claudeUnavailable
            when {
                off != null -> DsAlertLine(DsAlertTone.Warn, off)
                c.claudeLoad == "failed" -> DsAlertLine(DsAlertTone.Bad, notLoaded("the auto-compact sizes", c.reason), actionLabel = "Retry", onAction = onRetry)
                cl == null -> DsLoading(fill = false)
                else -> SettingsCard {
                    for (m in cl.models) DsSettingRow(claudeName(m)) {
                        DsSelect(
                            m.value.ifEmpty { "auto" }, listOf(DsOption("auto", "Auto")) + ChatsSettingsWords.sizes(m, cl.sizes).map { DsOption(it.toString(), DsContext.size(it)) },
                            { onClaude(m, it) }, Modifier.fillMaxWidth(), label = claudeName(m), height = dsFieldHeight(),
                        )
                    }
                }
            }
        }
    }
}

// ─── Claude › System prompt ───

data class PromptState(
    val settings: Load<ServerSettings> = Load.Loading,
    val project: String? = null,
    /** The project's own prompt: not known until the project list has come. */
    val projectPrompt: Load<String> = Load.Loading,
    val busy: String? = null,
    val note: Actions.Note? = null,
)

@Composable
fun PromptRoute() {
    val app = LocalAppServices.current
    val api = app.api
    val nav = LocalNavigator.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val actions = rememberActions()
    val settings = rememberLoad(what = "the settings") { api.system.settings() }
    val projects = rememberLoad(what = "this project’s prompt") { api.projects.list() }
    // Words not saved yet keep the page on the project they were typed for, as the web's does: another one picked in the
    // rail comes when they are saved. Kept with them, for a page that is left and come back to.
    var project by rememberSaveable { mutableStateOf(shell.currentProject) }
    var unsaved by rememberSaveable { mutableStateOf(false) }
    val gone = projects.value.valueOrNull?.none { it.alias == project } == true
    LaunchedEffect(shell.currentProject, unsaved, gone) { if (!unsaved || gone) project = shell.currentProject }
    PromptScreen(
        PromptState(settings.value, project, projectPromptOf(projects.value, project), actions.busy, actions.note),
        onSave = { all, mine ->
            val of = project
            actions.run("save", "Saved. New chats start with it.", after = { settings.reload(); projects.reload() }) {
                api.system.saveSettings(SettingsChange(systemPrompt = all))
                if (of != null && mine != null) api.projects.setSystemPrompt(of, mine)
            }
        },
        onChanged = { unsaved = it },
        onRetry = { settings.reload(); projects.reload() },
        onCloseNote = actions::clear,
        onBack = { nav.back() },
    )
}

/** [project]'s own prompt in the list; one that is not in it is not a project without a prompt. */
internal fun projectPromptOf(list: Load<List<Project>>, project: String?): Load<String> = when (list) {
    Load.Loading -> Load.Loading
    is Load.Failed -> list
    is Load.Ready -> list.value.firstOrNull { it.alias == project }?.let { Load.Ready(it.systemPrompt.orEmpty()) } ?: Load.Failed("the server does not list ${project ?: "it"}")
}

/** "214 of 8000", or "8003 of 8000, 3 too long". */
internal fun promptCount(n: Int, max: Int) = "$n of $max" + if (n > max) ", ${n - max} too long" else ""
internal fun promptTooLong(max: Int) = "Not saved: a prompt has at most $max characters"

@Composable
fun PromptScreen(state: PromptState, onSave: (String, String?) -> Unit = { _, _ -> }, onChanged: (Boolean) -> Unit = {}, onRetry: () -> Unit = {}, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {}) {
    SettingsPageFrame(SettingsPage.Prompt, state.note, onCloseNote, onBack) {
        SettingsLoaded(state.settings, "the settings", onRetry) { s ->
            var all by rememberTyped(s.systemPrompt)
            val now = if (state.project != null) state.projectPrompt.valueOrNull else null
            var mine by rememberTyped(now, of = state.project)
            // The project's is sent only when it is known and was changed: unread, it would be sent empty and wipe it.
            // A space at an end is no change: the server keeps the words without it.
            val changed = now != null && mine.trim() != now.trim()
            // Never cut what is pasted without a word: too long is said, and Save refuses it.
            val max = s.systemPromptMax
            val toast = rememberToast()
            val unsaved = all.trim() != s.systemPrompt.trim() || changed
            SettingsUnsaved(unsaved)
            // Not known yet, it says nothing: words typed before the page was left are still to be compared.
            // Said as it is drawn, not a moment later: a project picked in that moment must find it said.
            if (state.project == null || now != null) SideEffect { onChanged(unsaved) }
            SettingsColumn(foot = { DsButton("Save", { if (maxOf(all.length, mine.length) > max) toast(promptTooLong(max)) else onSave(all, if (changed) mine else null) }, variant = DsButtonVariant.Primary, busy = state.busy == "save") }) {
                SettingsPart("Everywhere", end = { DsFieldNote(promptCount(all.length, max), bad = all.length > max) }) {
                    DsTextArea(all, { all = it }, Modifier.fillMaxWidth(), placeholder = "Prefer small commits. Ask before installing anything globally.", panel = true, minLines = 6, maxLines = 14)
                }
                if (state.project != null) SettingsPart("Just ${state.project}", note = "Read last, so it wins where the two disagree.", end = if (now == null) null else { { DsFieldNote(promptCount(mine.length, max), bad = mine.length > max) } }) {
                    val l = state.projectPrompt
                    if (l is Load.Failed) NotLoaded("this project’s prompt", l.message, null, onRetry, fill = false)
                    else if (l is Load.Loading) DsLoading(fill = false)
                    else DsTextArea(mine, { mine = it }, Modifier.fillMaxWidth(), placeholder = "This repo deploys on merge to main. Never push directly.", panel = true, minLines = 6, maxLines = 14)
                } else SettingsWords("Open a project to give it a prompt of its own.")
                SettingsWords("Added to every chat and terminal that starts from now on: one already open keeps the words it began with. Scheduled jobs do not get it, so an edit here cannot change what runs unattended.")
            }
        }
    }
}

// ─── Claude › Usage and idle panes ───

data class GeneralState(val settings: Load<ServerSettings> = Load.Loading, val busy: String? = null, val note: Actions.Note? = null, val now: Long = System.currentTimeMillis())

object GeneralWords {
    private fun JsonObject?.word(k: String) = (this?.get(k) as? JsonPrimitive)?.contentOrNull.orEmpty()

    /** "Last: opened a window, 14:02. The window open now resets 17:00." */
    fun warm(w: JsonObject?, now: Long): String {
        val at = Fmt.iso(w.word("lastWarmAt"))
        val reset = Fmt.iso(w.word("lastKnownReset"))
        return listOfNotNull(
            if (at > 0) "Last: ${w.word("lastWarmResult").ifEmpty { "no answer" }}, ${SettingsWhen.at(at, now)}." else null,
            if (reset > 0) (if (reset > now) "The window open now resets " else "No window is open. The last one ended ") + SettingsWhen.at(reset, now) + "." else null,
        ).joinToString(" ")
    }

    /** What stopping the warm-up takes with it: [n] messages waiting for the reset it notices. */
    fun stop(n: Int): String = (if (n == 1) "1 scheduled message is" else "$n scheduled messages are") +
        " waiting to be sent when the limit resets. This is what notices the reset, so stopping it clears " + (if (n == 1) "it." else "them.")
}

@Composable
fun GeneralRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val actions = rememberActions()
    val settings = rememberLoad(what = "the settings") { api.system.settings() }
    var ask by remember { mutableStateOf<SettingsQuestion?>(null) }
    val toast = rememberToast()
    val here = remember { booleanArrayOf(true) }
    DisposableEffect(Unit) { onDispose { here[0] = false } }
    fun warm(on: Boolean) = actions.run("warm", after = settings::reload) {
        val gone = api.system.saveSettings(SettingsChange(limitWarmup = on)).clearedLimitReset
        actions.note = Actions.Note(if (on) "Crundi keeps the 5-hour window warm" else if (gone > 0) "Stopped, and $gone waiting " + (if (gone == 1) "message" else "messages") + " cleared" else "Stopped", false)
    }
    GeneralScreen(
        GeneralState(settings.value, actions.busy, actions.note),
        // The warm-up is what notices the reset: messages waiting for it go with it. Asked now, not from when the page was drawn.
        onWarmup = { on ->
            if (on) warm(true) else actions.run("ask") {
                val n = runCatching { api.system.settings().queuedLimitReset }.getOrDefault(0)
                if (n > 0) ask = question("Stop keeping the window warm?", GeneralWords.stop(n), "Stop it", danger = true) { warm(false) } else warm(false)
            }
        },
        // Typed, and then Back: the page is gone before the answer, so it is sent all the same and said over whatever is there.
        onAutoPark = { m, refused ->
            SettingsScope.launch {
                val said = try { api.system.saveSettings(SettingsChange(autoParkMinutes = m)); Actions.Note(parkWords(m), false) } catch (e: Exception) { refused(); Actions.Note("Idle panes: " + errorOrUnsupported(e), true) }
                if (here[0]) { actions.note = said; settings.reload() } else toast(said.text)
            }
        },
        onRetry = settings::reload,
        onCloseNote = actions::clear,
        onBack = { nav.back() },
    )
    SettingsAsk(ask) { ask = null }
}

/** Saves what was typed on a page that has been left: it lives as long as the app. */
internal val SettingsScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

private fun parkWords(m: Int) = if (m == 0) "Idle panes stay open" else "Idle panes close after $m minutes"

@Composable
fun GeneralScreen(state: GeneralState, onWarmup: (Boolean) -> Unit = {}, onAutoPark: (Int, refused: () -> Unit) -> Unit = { _, _ -> }, onRetry: () -> Unit = {}, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {}) {
    SettingsPageFrame(SettingsPage.General, state.note, onCloseNote, onBack) {
        SettingsLoaded(state.settings, "the settings", onRetry) { s ->
            val warm = s.limitWarmup
            val on = (warm?.get("enabled") as? JsonPrimitive)?.booleanOrNull == true
            SettingsColumn {
                SettingsPart(
                    "Usage",
                    note = "Claude’s 5-hour allowance starts with your first message and can run out in the middle of your work. When the last window has ended while you were away, Crundi sends one word to open the next. Never while a session is working.",
                ) {
                    SettingsCard { DsSettingSwitch("Keep the 5-hour window warm", on, onWarmup, desc = GeneralWords.warm(warm, state.now), enabled = state.busy != "warm") }
                }
                SettingsPart(
                    "Idle panes",
                    note = "A chat or a Claude terminal with nothing going on closes once you have been away this long too. It keeps its place, and Resume picks the conversation up. Shells are never closed. After a restart, the panes that were open come back the same way.",
                ) {
                    var text by rememberTyped(s.autoParkMinutes.toString())
                    var error by remember { mutableStateOf<String?>(null) }
                    // What was sent last: Done, losing the focus and leaving can all come for the same number.
                    var sent by remember(s.autoParkMinutes) { mutableIntStateOf(s.autoParkMinutes) }
                    val wrong = { t: Int -> t < 0 || (t != 0 && t < s.autoParkMin) }
                    // What is typed is read as it saves, not from when this was last drawn: typing and leaving can be one moment.
                    val save = { left: Boolean ->
                        val typed = text.toIntOrNull() ?: -1
                        if (typed != sent) {
                            // Refused, it was not sent: the same number can be tried again.
                            if (!wrong(typed)) { sent = typed; onAutoPark(typed) { if (sent == typed) sent = s.autoParkMinutes } } else if (!left) error = "0, or ${s.autoParkMin} minutes or more"
                        }
                    }
                    // A number the server would refuse cannot be saved on leaving: that is asked about instead.
                    SettingsUnsaved(wrong(text.toIntOrNull() ?: -1))
                    val leaving by rememberUpdatedState(save)
                    DisposableEffect(Unit) { onDispose { leaving(true) } }
                    SettingsCard {
                        SettingsNumberRow(
                            "Close idle panes after", text, { t -> text = t.take(5); error = null }, "minutes", desc = "At least ${s.autoParkMin}. 0 never closes them.", error = error,
                            onFocus = { f -> if (!f) save(false) }, onDone = { save(false) },
                        )
                    }
                }
            }
        }
    }
}
