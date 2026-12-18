package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.size
import androidx.compose.ui.draw.clip
import mv.obitech.crundi.api.model.TelegramChannel
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.api.model.ClaudeAutocompact
import mv.obitech.crundi.api.model.ClaudeAutocompactModel
import mv.obitech.crundi.api.model.ClaudeUpdate
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import androidx.compose.foundation.layout.widthIn
import mv.obitech.crundi.ui.ds.DsSheetNote
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.api.model.NotifyChannel
import mv.obitech.crundi.api.model.ServerSettings
import mv.obitech.crundi.api.model.SettingsChange
import mv.obitech.crundi.api.model.UpdateStatus
import mv.obitech.crundi.ui.components.BadgeKind
import mv.obitech.crundi.ui.components.Banner
import mv.obitech.crundi.ui.components.ButtonKind
import mv.obitech.crundi.ui.components.CrundiButton
import mv.obitech.crundi.ui.components.CrundiDialog
import mv.obitech.crundi.ui.components.CrundiDivider
import mv.obitech.crundi.ui.components.CrundiSwitchRow
import mv.obitech.crundi.ui.components.CrundiTextField
import mv.obitech.crundi.ui.components.ErrorState
import mv.obitech.crundi.ui.components.ListRow
import mv.obitech.crundi.ui.components.LoadingState
import mv.obitech.crundi.ui.components.PanelHeader
import mv.obitech.crundi.ui.components.StatusBadge
import mv.obitech.crundi.ui.components.TopBar
import mv.obitech.crundi.ui.icons.CrundiIcon
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.Dimens

/** The front page's groups, in order. */
enum class SettingsGroup(val title: String) { Server("Server"), Claude("Claude"), Access("Alerts and access") }

/** The settings pages, each a detail route under "settings/", listed on the front page under [group] in this order. */
enum class SettingsPage(val route: String, val title: String, val icon: String, val blurb: String, val group: SettingsGroup) {
    Server("settings/server", "Server and Claude Code", "server", "Version, updates, release channel, restart", SettingsGroup.Server),
    Config("settings/config", "Configuration", "settings", "Telegram, projects folder, port, tunnel", SettingsGroup.Server),
    Backup("settings/backup", "Backup and restore", "upload", "Encrypted backups to S3-compatible storage, and restoring them", SettingsGroup.Server),
    Homepool("settings/homepool", "Homepool", "network", "A shared exit through your home lines or the server: nodes, access, requests", SettingsGroup.Server),
    Workers("settings/workers", "Workers", "server", "Your PCs working for this server: add one, switches, labels, a terminal", SettingsGroup.Server),
    Machine("settings/machine", "This machine", "hard-drive", "CPU, memory, disk, and space to reclaim", SettingsGroup.Server),
    Logs("settings/logs", "Server logs", "file-text", "What the server is saying, live", SettingsGroup.Server),
    Prompt("settings/prompt", "System prompt", "message-square", "Added to every chat and terminal Crundi starts", SettingsGroup.Claude),
    Skills("settings/skills", "Skills", "zap", "Claude skills for every project or one: install, edit, delete", SettingsGroup.Claude),
    General("settings/general", "Usage and idle panes", "clock", "Keep the 5-hour window warm, close idle panes", SettingsGroup.Claude),
    Voice("settings/voice", "Voice assistant", "mic", "Cru's brain, model, voice, keys, spending, notebook", SettingsGroup.Claude),
    Notifications("settings/notifications", "Notifications", "bell", "Channels, and which events are worth telling you", SettingsGroup.Access),
    SignIn("settings/signin", "Sign-in", "key", "Telegram, password, Google, GitHub: how you sign in", SettingsGroup.Access),
    Sessions("settings/sessions", "Signed-in devices", "smartphone", "Where you are signed in; sign others out", SettingsGroup.Access),
    ;

    companion object {
        /** The page at [route] ("settings/voice"), or null. */
        fun byRoute(route: String): SettingsPage? = entries.firstOrNull { it.route == route }
    }
}

// ─── Front page ───

/**
 * [homepool]: the server has homepool (capability "homepool") and this is
 * its owner; without it the Homepool page is not listed. [homepoolStatus]:
 * this phone's node in one line ("Sharing this phone: Connected, 120 MB
 * today"), null when the phone is not a node. [workers]: the server has
 * workers (capability "workers") and this is its owner; without it the
 * Workers page is not listed.
 */
data class SettingsHome(val update: UpdateStatus? = null, val host: String = "", val appVersion: String = "", val homepool: Boolean = false, val homepoolStatus: String? = null, val workers: Boolean = false, val chats: SettingsChats = SettingsChats())

/**
 * Settings › Chats (build spec 3, 3.12; O5): the defaults for new chats,
 * on /api/chat-defaults. [supported]: the server has "chat-defaults";
 * [owner]: not a collaborator (the defaults are the owner's); [defaults]
 * once loaded; [missing]: the server answered the route with 404 or 405 (an
 * older one); [failed]: the load failed otherwise (a 500, no connection),
 * said with Retry. Nothing is claimed until the defaults are known.
 */
data class SettingsChats(
    val supported: Boolean = false,
    val owner: Boolean = true,
    val defaults: ChatDefaults? = null,
    val missing: Boolean = false,
    val failed: Boolean = false,
    /** The server has "claude-autocompact-settings" (build spec 4, O6): the Auto-compact row is Claude Code's own setting, per model. */
    val claudeSupported: Boolean = false,
    /** GET /api/claude-autocompact once loaded. */
    val claude: ClaudeAutocompact? = null,
    /** How its load ended: null while it runs (or done), "missing" (404 or 405: today's row stays), "failed" (Retry), "invalid" (the settings file is not valid JSON). */
    val claudeLoad: String? = null,
    /** A refused change, in the server's words: the alert line under the rows. */
    val claudeError: String? = null,
) {
    /** Why the two rows cannot be changed, or null. */
    val unavailable: String? get() = when {
        !supported || missing -> "This server does not support it"
        !owner -> "Only the owner can set this"
        else -> null
    }

    /** The Auto-compact row is the per-model list of Claude Code's own setting (not today's default for new chats). */
    val perModel: Boolean get() = claudeSupported && claudeLoad != "missing"

    /** Why the per-model row cannot be changed, or null. */
    val claudeUnavailable: String? get() = when {
        !owner -> "Only the owner can set this"
        claudeLoad == "invalid" -> ChatsSettingsWords.INVALID
        claude?.env != null -> ChatsSettingsWords.ENV
        else -> null
    }
}

/** The web's explanations under the two rows (webapp-html.js, Settings › Chats), word for word. */
object ChatsSettingsWords {
    const val MODE = "Permission mode for new chats"
    const val MODE_DESC = "A new chat or Claude terminal starts in this mode. Every one can still switch to Bypass checks later, in its own mode menu."
    const val COMPACT = "Auto-compact for new chats"
    const val COMPACT_DESC = "How full the context gets before Claude Code compacts it. A chat can change its own in the model menu, from its next start."
    const val COMPACT_NOTE = "Takes effect when a chat starts. Each chat can choose its own in its model menu."
    const val FAILED = "Could not load it"
    // Build spec 4, O6: Claude Code's own setting, per model.
    const val CLAUDE = "Auto-compact"
    // The web's words to the letter (webapp-html.js settingsAc*), its typographic apostrophe included; two sentences keep their full stops (F45).
    const val CLAUDE_DESC = "Claude Code’s setting for each model. Every chat and terminal of that model uses it."
    const val CLAUDE_SHEET_DESC = "Claude Code’s setting for each model"
    const val CLAUDE_NOTE = "Saved in Claude Code’s settings on the server. A running chat takes a change from its model menu at once."

    /** A model's sizes' description: "Claude Code’s setting for every Opus 5.5 chat". */
    fun modelDesc(name: String) = "Claude Code’s setting for every $name chat"
    const val ENV = "Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW"
    const val INVALID = "Claude Code’s settings file is not valid JSON. Fix it on the server first."

    /** The row's value: "Auto" when every model is Auto, else "Set for 2 models". */
    fun claudeValue(c: ClaudeAutocompact): String {
        val set = c.models.count { !it.auto }
        return when (set) { 0 -> "Auto"; 1 -> "Set for 1 model"; else -> "Set for $set models" }
    }

    /** A model's sizes: Auto, then D13's sizes (the server's list when it gives one) not over its window, its own size put in its place. */
    fun sizes(m: ClaudeAutocompactModel, offered: List<Long>): List<Long> {
        val all = offered.ifEmpty { mv.obitech.crundi.api.ChatsApi.AUTOCOMPACT_SIZES }.filter { m.window <= 0 || it <= m.window }
        val n = m.value.toLongOrNull()?.takeIf { it > 0 } ?: return all
        return if (n in all) all else (all + n).sorted()
    }

    /** The toast after a change: "Opus 5.5: auto-compact at 400k", "Opus 5.5: auto-compact Auto". */
    fun saved(name: String, value: String): String {
        val n = value.toLongOrNull()?.takeIf { it > 0 }
        return "$name: auto-compact " + if (n != null) "at " + mv.obitech.crundi.ui.ds.DsContext.size(n) else "Auto"
    }

    /** How a load of /api/claude-autocompact ended in an error: "missing", "invalid" or "failed". */
    fun loadError(e: Throwable): String = when {
        mv.obitech.crundi.ui.components.routeMissing(e) -> "missing"
        e.message.orEmpty().contains("not valid JSON", ignoreCase = true) -> "invalid"
        else -> "failed"
    }
}

/** The choices of "Permission mode for new chats": Claude Code's own setting (""), then the six modes. */
val NEW_CHAT_MODES: List<Pair<String, String>> = listOf("" to "Claude Code's own setting") + mv.obitech.crundi.ui.chats.ALL_MODES.map { it.key to it.name }

/** The default mode in words ("Manual"; "Claude Code's own setting" when none). */
fun newChatModeWords(mode: String): String = NEW_CHAT_MODES.firstOrNull { it.first == mode }?.second ?: mv.obitech.crundi.ui.chats.permMode(mode).name

@Composable
fun SettingsRoute() {
    val app = LocalAppServices.current
    val nav = LocalNavigator.current
    val host = LocalHost.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val update = rememberLoad { app.api.system.update() }
    val tour = LocalWhatsNew.current
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    val role by app.api.events.state.collectAsStateWithLifecycle(initialValue = app.api.events.lastState)
    val node by mv.obitech.crundi.homepool.Homepool.snapshot.collectAsStateWithLifecycle()
    val homepool = mv.obitech.crundi.api.HomepoolApi.supported(shell.capabilities) && role?.role != "collaborator"
    val workers = mv.obitech.crundi.api.WorkersApi.supported(shell.capabilities) && role?.role != "collaborator"
    // Settings › Chats: the defaults for new chats, the owner's, on a server that keeps them.
    val chatDefaultsOk = mv.obitech.crundi.api.ChatsApi.Caps.DEFAULTS in shell.capabilities
    val owner = role?.role != "collaborator"
    var chatDefaults by remember { mutableStateOf<ChatDefaults?>(null) }
    // How the last load ended: null while it runs (or before), "missing" for a 404 or 405, "failed" for anything else.
    var chatLoad by remember { mutableStateOf<String?>(null) }
    var chatLoadSeq by remember { mutableStateOf(0) }
    LaunchedEffect(chatDefaultsOk, owner, chatLoadSeq) {
        if (!chatDefaultsOk || !owner) return@LaunchedEffect
        chatLoad = null
        try { chatDefaults = app.api.chats.defaults() }
        catch (e: Exception) { chatLoad = if (mv.obitech.crundi.ui.components.routeMissing(e)) "missing" else "failed" }
    }
    // Settings › Chats' Auto-compact (build spec 4, O6): Claude Code's own setting per model, on a server that has it.
    val claudeOk = mv.obitech.crundi.api.ChatsApi.Caps.CLAUDE_AUTOCOMPACT in shell.capabilities
    var claude by remember { mutableStateOf<mv.obitech.crundi.api.model.ClaudeAutocompact?>(null) }
    var claudeLoad by remember { mutableStateOf<String?>(null) }
    var claudeError by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(claudeOk, owner, chatLoadSeq) {
        if (!claudeOk || !owner) return@LaunchedEffect
        claudeLoad = null
        try { claude = app.api.chats.claudeAutocompact() }
        catch (e: Exception) { claudeLoad = ChatsSettingsWords.loadError(e) }
    }
    // Changed on another client (the SSE event "claude-autocompact"): read it again.
    LaunchedEffect(claudeOk, owner) {
        if (!claudeOk || !owner) return@LaunchedEffect
        app.api.events.changes("claude-autocompact").collect {
            try { claude = app.api.chats.claudeAutocompact(); claudeLoad = null } catch (e: Exception) { claudeLoad = ChatsSettingsWords.loadError(e) }
        }
    }
    fun saveClaude(m: mv.obitech.crundi.api.model.ClaudeAutocompactModel, value: String) {
        scope.launch {
            claudeError = null
            try {
                claude = app.api.chats.setClaudeAutocompact(m.full, value)
                android.widget.Toast.makeText(ctx.applicationContext, ChatsSettingsWords.saved(m.name.ifEmpty { mv.obitech.crundi.ui.chats.ModelWords.pretty(m.full) }, value), android.widget.Toast.LENGTH_SHORT).show()
            } catch (e: Exception) {
                claudeError = if (ChatsSettingsWords.loadError(e) == "invalid") ChatsSettingsWords.INVALID else mv.obitech.crundi.ui.components.errorOrUnsupported(e)
            }
        }
    }
    fun saveDefaults(mode: String?, autocompact: String?) {
        scope.launch {
            try { chatDefaults = app.api.chats.setDefaults(permissionMode = mode, autocompact = autocompact) }
            catch (e: Exception) { android.widget.Toast.makeText(ctx.applicationContext, mv.obitech.crundi.ui.components.errorOrUnsupported(e), android.widget.Toast.LENGTH_SHORT).show() }
        }
    }
    SettingsScreen(
        SettingsHome(update.value.valueOrNull, shell.serverHost, mv.obitech.crundi.BuildConfig.VERSION_NAME, homepool, homepoolStatusLine(node), workers, SettingsChats(
            chatDefaultsOk, owner, chatDefaults, missing = chatLoad == "missing", failed = chatLoad == "failed",
            claudeSupported = claudeOk, claude = claude, claudeLoad = claudeLoad, claudeError = claudeError,
        )),
        onPage = { nav.to(it.route) }, onAppSettings = host::openAppSettings,
        onChatMode = { saveDefaults(it, null) }, onChatAutocompact = { saveDefaults(null, it) }, onChatRetry = { chatLoadSeq++ },
        onClaudeAutocompact = ::saveClaude, onClaudeErrorDismiss = { claudeError = null },
        // As the web's "Show it again": the latest edition, and nothing marked seen.
        onWhatsNew = tour?.let { t -> { scope.launch { if (!t.showAgain()) android.widget.Toast.makeText(ctx.applicationContext, "Nothing new to show for this version.", android.widget.Toast.LENGTH_SHORT).show() } } },
    )
}

@Composable
fun SettingsScreen(
    home: SettingsHome, onPage: (SettingsPage) -> Unit = {}, onAppSettings: () -> Unit = {}, onWhatsNew: (() -> Unit)? = null,
    onChatMode: (String) -> Unit = {}, onChatAutocompact: (String) -> Unit = {}, onChatRetry: () -> Unit = {},
    onClaudeAutocompact: (ClaudeAutocompactModel, String) -> Unit = { _, _ -> }, onClaudeErrorDismiss: () -> Unit = {},
) {
    Column(Modifier.fillMaxSize()) {
        PanelHeader("Settings", meta = home.host.takeIf { it.isNotEmpty() }?.let { "Server $it" })
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = 8.dp)) {
            val u = home.update?.update
            if (u != null && u.available) Banner("Version ${u.latest} is available. Open Server and Claude Code to update.", Modifier.padding(horizontal = Dimens.ScreenPad, vertical = 6.dp).fillMaxWidth(), BadgeKind.Accent, "download")
            for (g in SettingsGroup.entries) Group(g.title) {
                for (p in SettingsPage.entries.filter { it.group == g && (it != SettingsPage.Homepool || home.homepool) && (it != SettingsPage.Workers || home.workers) }) {
                    ListRow(
                        p.title, subtitle = if (p == SettingsPage.Server && u != null) "Version ${u.current}" + (if (u.available) " · ${u.latest} is available" else " · up to date")
                            else if (p == SettingsPage.Homepool && home.homepoolStatus != null) home.homepoolStatus else p.blurb,
                        icon = p.icon, onClick = { onPage(p) },
                        trailing = { CrundiIcon("chevron-right", size = Dimens.IconSm, tint = CrundiColors.TextMuted) },
                    )
                }
            }
            Group("This phone") {
                ListRow(
                    "App settings", subtitle = "Notifications, bubbles and paired servers on this phone" + (if (home.appVersion.isNotEmpty()) " · app ${home.appVersion}" else ""),
                    icon = "smartphone", onClick = onAppSettings,
                    trailing = { CrundiIcon("chevron-right", size = Dimens.IconSm, tint = CrundiColors.TextMuted) },
                )
            }
            if (onWhatsNew != null) Group("What's new") {
                ListRow(
                    "Show it again", subtitle = "A short tour of what the latest update added",
                    icon = "info", onClick = onWhatsNew,
                    trailing = { CrundiIcon("chevron-right", size = Dimens.IconSm, tint = CrundiColors.TextMuted) },
                )
            }
            ChatsGroup(home.chats, onChatMode, onChatAutocompact, onChatRetry, onClaudeAutocompact, onClaudeErrorDismiss)
        }
    }
}

/**
 * Settings › Chats, the last group, as the web draws it (F5): two rows,
 * "Permission mode for new chats" and "Auto-compact", each with its icon,
 * the web's explanation under the title, the value on the right (a size in
 * mono) and a chevron; a press opens the choices in a sheet, the chosen one
 * ticked. Unavailable, a row is greyed and says why in place of its
 * explanation; a failed load says "Could not load it" with Retry; while
 * loading the value reads "Loading…".
 *
 * On a server with "claude-autocompact-settings" (build spec 4, O6) the
 * Auto-compact row is Claude Code's own setting for each model: "Auto"
 * or "Set for 2 models", its sheet the plan's models with their values, a
 * model's chevron opening its sizes in place. An older server keeps phase
 * 3's "Auto-compact for new chats" on /api/chat-defaults. [openAt] opens a
 * sheet drawn in place ("mode", "autocompact", "claude", or "claude:<full>"
 * for a model's sizes): the pictures.
 */
@Composable
internal fun ChatsGroup(
    c: SettingsChats, onMode: (String) -> Unit, onAutocompact: (String) -> Unit, onRetry: () -> Unit = {},
    onClaude: (ClaudeAutocompactModel, String) -> Unit = { _, _ -> }, onClaudeErrorDismiss: () -> Unit = {},
    openAt: String? = null,
) {
    var open by remember { mutableStateOf(openAt) }
    val why = c.unavailable
    val d = c.defaults
    val compactSet = d != null && d.autocompact.isNotEmpty() && d.autocompact != "auto"
    val cWhy = c.claudeUnavailable
    val cl = c.claude
    Group("Chats", flat = true) {
        DsTheme {
            androidx.compose.foundation.layout.BoxWithConstraints {
                // The value takes at most a little over a third of the row, as the web's (max-width 36%), and wraps.
                val valueMax = maxWidth * 0.36f
                Column {
                    ChatsDefaultRow(
                        "shield", ChatsSettingsWords.MODE, why ?: ChatsSettingsWords.MODE_DESC, why != null,
                        value = when { why != null || c.failed -> ""; d == null -> "Loading…"; else -> newChatModeWords(d.permissionMode) },
                        mono = false, valueMax = valueMax, enabled = why == null && d != null,
                    ) { open = "mode" }
                    if (c.perModel) ChatsDefaultRow(
                        "layers", ChatsSettingsWords.CLAUDE, cWhy ?: ChatsSettingsWords.CLAUDE_DESC, cWhy != null,
                        value = when { cWhy != null || c.claudeLoad == "failed" -> ""; cl == null -> "Loading…"; else -> ChatsSettingsWords.claudeValue(cl) },
                        mono = false, valueMax = valueMax, enabled = cWhy == null && cl != null,
                    ) { open = "claude" }
                    else ChatsDefaultRow(
                        "layers", ChatsSettingsWords.COMPACT, why ?: ChatsSettingsWords.COMPACT_DESC, why != null,
                        value = when { why != null || c.failed -> ""; d == null -> "Loading…"; else -> mv.obitech.crundi.ui.chats.ModelWords.autocompact(d.autocompact) },
                        mono = compactSet, valueMax = valueMax, enabled = why == null && d != null,
                    ) { open = "autocompact" }
                    val failed = (why == null && c.failed) || (c.perModel && cWhy == null && c.claudeLoad == "failed")
                    if (failed) Row(
                        Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
                    ) {
                        Text(ChatsSettingsWords.FAILED, style = DsType.Control.copy(color = DsColors.T2))
                        DsButton("Retry", onRetry, small = true)
                    }
                    if (c.perModel && c.claudeError != null) mv.obitech.crundi.ui.ds.DsAlertLine(
                        c.claudeError, onClaudeErrorDismiss, Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
                    )
                }
            }
        }
    }
    val inPlace = openAt != null
    val o = open ?: return
    when {
        o == "mode" && d != null -> ChatsSheet(inPlace, { open = null }, ChatsSettingsWords.MODE) {
            for ((key, name) in NEW_CHAT_MODES) DsSheetRow(null, name, { open = null; onMode(key) }, ticked = d.permissionMode == key,
                description = if (key.isEmpty()) "As Claude Code’s permissions.defaultMode says" else mv.obitech.crundi.ui.chats.permMode(key).desc)
        }
        o == "autocompact" && d != null -> ChatsSheet(inPlace, { open = null }, ChatsSettingsWords.COMPACT) {
            DsSheetRow(null, "Auto", { open = null; onAutocompact("auto") }, ticked = !compactSet, description = "As Claude Code decides for the model")
            for (n in mv.obitech.crundi.api.ChatsApi.AUTOCOMPACT_SIZES) DsSheetRow(null, mv.obitech.crundi.ui.ds.DsContext.size(n), { open = null; onAutocompact(n.toString()) }, ticked = d.autocompact == n.toString(), monoTitle = true)
            DsSheetNote(ChatsSettingsWords.COMPACT_NOTE)
        }
        (o == "claude" || o.startsWith("claude:")) && cl != null -> {
            val m = if (o == "claude") null else cl.models.firstOrNull { it.full == o.removePrefix("claude:") }
            fun nameOf(x: ClaudeAutocompactModel) = x.name.ifEmpty { mv.obitech.crundi.ui.chats.ModelWords.pretty(x.full) }
            // One sheet: a model's sizes open in its place with "‹ Auto-compact" first (F26/F43), as the web's list.
            ChatsSheet(inPlace, { open = null }, ChatsSettingsWords.CLAUDE, if (m == null) ChatsSettingsWords.CLAUDE_SHEET_DESC else ChatsSettingsWords.modelDesc(nameOf(m))) {
                if (m == null) {
                    for (x in cl.models) DsSheetRow(
                        null, nameOf(x), { open = "claude:" + x.full },
                        value = mv.obitech.crundi.ui.chats.ModelWords.autocompact(x.value), mono = !x.auto, chevron = true,
                    )
                } else {
                    DsSheetRow("chevron-left", ChatsSettingsWords.CLAUDE, { open = "claude" })
                    mv.obitech.crundi.ui.ds.DsSheetSeparator()
                    DsSheetRow(null, "Auto", { open = null; onClaude(m, "auto") }, ticked = m.auto)
                    for (n in ChatsSettingsWords.sizes(m, cl.sizes)) DsSheetRow(
                        null, mv.obitech.crundi.ui.ds.DsContext.size(n), { open = null; onClaude(m, n.toString()) }, ticked = m.value == n.toString(), monoTitle = true,
                    )
                }
                mv.obitech.crundi.ui.ds.DsSheetSeparator()
                DsSheetNote(ChatsSettingsWords.CLAUDE_NOTE)
            }
        }
    }
}

/** A sheet of Settings › Chats: a bottom sheet, or drawn where it stands ([inPlace], the pictures). */
@Composable
private fun ChatsSheet(inPlace: Boolean, onDismiss: () -> Unit, title: String, description: String? = null, content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) = DsTheme {
    if (inPlace) mv.obitech.crundi.ui.ds.DsSheetSurface(title = title, description = description, content = content)
    else DsBottomSheet(onDismiss = onDismiss, title = title, description = description, content = content)
}

/** One row of Settings › Chats: the sheet row anatomy (icon, title, its explanation), the value at the end (wrapping, at most [valueMax]) and a chevron. */
@Composable
private fun ChatsDefaultRow(icon: String, title: String, description: String, unavailable: Boolean, value: String, mono: Boolean, valueMax: androidx.compose.ui.unit.Dp, enabled: Boolean, onClick: () -> Unit) {
    DsSheetRow(
        icon, title, onClick, description = description, unavailable = unavailable || !enabled, wrap = true,
        trailing = {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                if (value.isNotEmpty()) Text(
                    value, style = (if (mono) DsType.Control.merge(DsType.Figures) else DsType.Control).copy(color = if (unavailable) DsColors.T3 else DsColors.T2, textAlign = androidx.compose.ui.text.style.TextAlign.End),
                    modifier = Modifier.widthIn(max = valueMax),
                )
                DsIcon("chevron-right", size = DsDimens.SheetValueChevron, tint = DsColors.T3)
            }
        },
    )
}

/** A settings detail page: its own top bar with Back, the note, and a scrolling body. */
@Composable
fun SettingsPageFrame(page: SettingsPage, note: Actions.Note? = null, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {}, actions: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit = {}, body: @Composable () -> Unit) {
    Column(Modifier.fillMaxSize()) {
        TopBar(page.title, onBack = onBack, actions = actions)
        NoteBanner(note, onCloseNote)
        body()
    }
}

@Composable
fun ScrollBody(content: @Composable () -> Unit) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = 8.dp)) { content() }
}

// ─── Server and Claude Code ───

data class ServerPageState(
    val update: Load<UpdateStatus> = Load.Loading,
    val claude: Load<ClaudeUpdate> = Load.Loading,
    val busy: String? = null,
    val note: Actions.Note? = null,
)

class ServerPageEvents(
    val onCheck: () -> Unit = {},
    val onApply: () -> Unit = {},
    val onChannel: (String) -> Unit = {},
    val onRestart: () -> Unit = {},
    val onCheckClaude: () -> Unit = {},
    val onUpdateClaude: (String) -> Unit = {},
    val onCloseNote: () -> Unit = {},
    val onBack: () -> Unit = {},
)

/** How often the Server page asks again while an update is running (the web page's interval). */
private const val UPDATE_POLL_MS = 5_000L

@Composable
fun ServerPageRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val actions = rememberActions()
    var force by remember { mutableStateOf(false) }
    // Set by the reloads below: they ask for the status only, not for GitHub to be asked again each time.
    val quiet = remember { booleanArrayOf(false) }
    val update = rememberLoad(force) { api.system.update(force && !quiet[0]) }
    val claude = rememberLoad(force) { api.system.claude(force) }
    // While an update runs the server restarts underneath: keep asking, as the web page does, so the
    // new version, or why the update stopped, shows by itself. A failed answer keeps what was shown.
    val applying = update.value.valueOrNull?.update?.applying == true
    LaunchedEffect(applying) {
        while (applying) { delay(UPDATE_POLL_MS); quiet[0] = true; update.reload() }
    }
    ServerPageScreen(
        ServerPageState(update.value, claude.value, actions.busy, actions.note),
        ServerPageEvents(
            onCheck = { quiet[0] = false; if (force) { update.reload(); claude.reload() } else force = true },
            onApply = { actions.run("apply", "Updating to ${update.value.valueOrNull?.update?.latest}", update::reload) { api.system.applyUpdate() } },
            onChannel = { c -> actions.run("channel", if (c == "dev") "Dev releases on" else "Production releases", update::reload) { api.system.setUpdateChannel(c) } },
            onRestart = { actions.run("restart", "Restarting…") { api.system.restart() } },
            onCheckClaude = { if (force) claude.reload() else force = true },
            onUpdateClaude = { v ->
                val beyond = claude.value.valueOrNull?.beyondTested == true
                actions.run("claude", "Claude Code updated to $v", claude::reload) { api.system.updateClaude(v, allowBeyondTested = beyond) }
            },
            onCloseNote = actions::clear,
            onBack = { nav.back() },
        ),
    )
}

@Composable
fun ServerPageScreen(state: ServerPageState, events: ServerPageEvents = ServerPageEvents()) {
    var confirmApply by remember { mutableStateOf(false) }
    var confirmRestart by remember { mutableStateOf(false) }
    var confirmDev by remember { mutableStateOf(false) }
    var confirmClaude by remember { mutableStateOf(false) }
    SettingsPageFrame(SettingsPage.Server, state.note, events.onCloseNote, events.onBack) {
        ScrollBody {
            Group("Server") {
                when (val l = state.update) {
                    Load.Loading -> Text("Checking for updates…", style = CrundiType.Small)
                    is Load.Failed -> Text("Could not check for updates: ${l.message}", style = CrundiType.Small.copy(color = CrundiColors.Red))
                    is Load.Ready -> {
                        val u = l.value.update
                        Text("Version ${u.current}", style = CrundiType.Heading)
                        Text(
                            when {
                                u.applying -> "Updating… the server will restart on its own."
                                u.available && u.channel == "dev" -> if (u.latestKind == "dev") "Dev build ${u.latest} is available." else "Production release ${u.latest} is available."
                                u.available -> "Version ${u.latest} is available."
                                u.error.isNotEmpty() -> "Last check failed: ${u.error}"
                                else -> "Up to date · checked ${Fmt.ago(u.checkedAt)}."
                            },
                            style = CrundiType.Small.copy(color = if (u.available) CrundiColors.AccentHover else CrundiColors.TextSecondary),
                        )
                        if (u.blocker.isNotEmpty()) Text(u.blocker, style = CrundiType.Small.copy(color = CrundiColors.Yellow))
                        // An update that did not finish: the server's sentence as it is (it says whether
                        // nothing was installed, or it was and needs a restart). The old version is still running.
                        u.failure?.takeIf { !u.applying && it.reason.isNotEmpty() }?.let { f ->
                            Text(f.reason, style = CrundiType.Small.copy(color = CrundiColors.Red))
                        }
                        @OptIn(ExperimentalLayoutApi::class)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            CrundiButton(if (u.available) "Check" else "Check now", events.onCheck, icon = "refresh")
                            if (u.available) CrundiButton(if (state.busy == "apply" || u.applying) "Working…" else "Update to ${u.latest}", { confirmApply = true },
                                kind = ButtonKind.Primary, icon = "download", enabled = state.busy != "apply" && !u.applying && u.blocker.isEmpty())
                        }
                        CrundiDivider()
                        Text("Release channel", style = CrundiType.Body)
                        Segments(listOf("production" to "Production", "dev" to "Dev"), u.channel, { c -> if (c == "dev" && u.channel != "dev") confirmDev = true else if (c != u.channel) events.onChannel(c) }, Modifier.fillMaxWidth())
                        Text("Dev gets preview builds early. A newer production release is offered either way.", style = CrundiType.Small)
                        if (u.channel == "production" && u.currentIsDev) Text("This server runs a dev build. Production updates resume once a production release is newer than ${u.current}.", style = CrundiType.Small.copy(color = CrundiColors.Yellow))
                        if (l.value.canRestart) {
                            CrundiDivider()
                            Text("Settings like the Telegram token and TLS only take effect after a restart.", style = CrundiType.Small)
                            CrundiButton("Restart server", { confirmRestart = true }, kind = ButtonKind.Danger, icon = "rotate-ccw", enabled = state.busy != "restart")
                        }
                    }
                }
            }
            Group("Claude Code") {
                when (val l = state.claude) {
                    Load.Loading -> Text("Checking…", style = CrundiType.Small)
                    is Load.Failed -> Text("Last check failed: ${l.message}", style = CrundiType.Small.copy(color = CrundiColors.Red))
                    is Load.Ready -> {
                        val c = l.value
                        Text("Version ${c.installed.ifEmpty { "—" }}", style = CrundiType.Heading)
                        Text(
                            when {
                                c.applying || state.busy == "claude" -> "Installing… this can take a minute."
                                c.installed.isEmpty() -> "Not installed, or not on the server's PATH."
                                c.error.isNotEmpty() -> "Last check failed: ${c.error}"
                                c.available -> "Version ${c.latest} is available."
                                else -> "Up to date."
                            },
                            style = CrundiType.Small,
                        )
                        if (c.tested.isNotEmpty()) Text(
                            "This Crundi build was tested with ${c.tested}." + (if (c.available && c.beyondTested) " ${c.latest} is newer than that: it will ask first." else ""),
                            style = CrundiType.Small,
                        )
                        if (c.needsSudo) Text("Installed system-wide, so updating uses sudo, which is also why Claude Code cannot update itself here.", style = CrundiType.Small)
                        if (c.blocker.isNotEmpty()) Text(c.blocker, style = CrundiType.Small.copy(color = CrundiColors.Yellow))
                        @OptIn(ExperimentalLayoutApi::class)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            CrundiButton(if (c.available) "Check" else "Check now", events.onCheckClaude, icon = "refresh")
                            if (c.available && c.canUpdate) CrundiButton("Update to ${c.latest}", { if (c.beyondTested) confirmClaude = true else events.onUpdateClaude(c.latest) },
                                kind = if (c.beyondTested) ButtonKind.Danger else ButtonKind.Primary, icon = "download", enabled = state.busy != "claude" && !c.applying)
                        }
                    }
                }
            }
        }
    }
    val latest = state.update.valueOrNull?.update?.latest.orEmpty()
    if (confirmApply) CrundiDialog("Update the server now?", { confirmApply = false },
        message = "This restarts Crundi when it finishes, which ends every running chat and terminal on it.",
        confirm = "Update to $latest", onConfirm = { confirmApply = false; events.onApply() })
    if (confirmRestart) CrundiDialog("Restart the server?", { confirmRestart = false },
        message = "This ends every running chat and terminal on it. It comes back on its own in a few seconds.",
        confirm = "Restart server", danger = true, onConfirm = { confirmRestart = false; events.onRestart() })
    if (confirmDev) CrundiDialog("Switch this server to dev releases?", { confirmDev = false },
        message = "Dev builds are previews of what is coming and may be less stable.\n\nYou cannot go back to production until a production release newer than your dev build is published: Crundi never installs an older version. A newer production release is always offered on the dev channel too.",
        confirm = "Use dev releases", onConfirm = { confirmDev = false; events.onChannel("dev") })
    val c = state.claude.valueOrNull
    if (confirmClaude && c != null) CrundiDialog("Install Claude Code ${c.latest}?", { confirmClaude = false },
        message = "Claude Code ${c.latest} is newer than the version this Crundi build was tested with.\n\nClaude Code is what every chat and terminal runs on, so a problem there affects all of them.",
        confirm = "Install anyway", danger = true, onConfirm = { confirmClaude = false; events.onUpdateClaude(c.latest) })
}

// ─── Notifications ───

/** The desktop's events, grouped, with their default. */
data class NotifyEvent(val group: String, val key: String, val label: String, val default: String)

val NOTIFY_EVENTS = listOf(
    NotifyEvent("Agent", "finished", "When agent finishes", "away"),
    NotifyEvent("Agent", "needsInput", "When agent needs input", "away"),
    NotifyEvent("Kanban", "kanbanTask", "Main task status change", "never"),
    NotifyEvent("Kanban", "kanbanSubtask", "Sub task status change", "never"),
    NotifyEvent("Schedule", "scheduleRun", "When a schedule executes", "away"),
    NotifyEvent("Schedule", "scheduledChat", "Result of a scheduled chat", "always"),
    NotifyEvent("Services", "serviceDown", "When a service crashes or stops", "always"),
    NotifyEvent("Services", "serviceUp", "When a service starts", "away"),
    NotifyEvent("Forwards", "forwardDown", "When a watched forward goes down", "always"),
    NotifyEvent("Forwards", "forwardUp", "When a watched forward is back", "away"),
    NotifyEvent("Mindmap", "mindmapAdd", "When a node is added", "never"),
    NotifyEvent("Mindmap", "mindmapDelete", "When a node is deleted", "never"),
    NotifyEvent("MCP Browser", "browserLaunch", "When a browser launches", "never"),
    NotifyEvent("MCP Browser", "browserStop", "When a browser stops", "never"),
    NotifyEvent("Security", "secretRequest", "Secret access requested", "always"),
    NotifyEvent("Collaborators", "collabPermission", "When a collaborator's Claude asks for permission", "away"),
    NotifyEvent("Updates", "updateAvailable", "When a new Claude Code version is out", "away"),
    NotifyEvent("Usage", "limitReset", "When a usage limit resets", "always"),
)

data class NotificationsState(
    val channels: Load<List<NotifyChannel>> = Load.Loading,
    val prefs: Load<Map<String, String>> = Load.Loading,
    val note: Actions.Note? = null,
    val busy: String? = null,
)

@Composable
fun NotificationsRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val actions = rememberActions()
    val channels = rememberLoad { api.system.channels() }
    val settings = rememberLoad { api.system.settings() }
    var local by remember { mutableStateOf<Map<String, String>?>(null) }
    val prefs: Load<Map<String, String>> = local?.let { Load.Ready(it) } ?: when (val s = settings.value) {
        is Load.Ready -> Load.Ready(s.value.notifyPrefs); is Load.Failed -> s; Load.Loading -> Load.Loading
    }
    NotificationsScreen(
        NotificationsState(channels.value, prefs, actions.note, actions.busy),
        onChannel = { ch, on -> actions.run(ch.id, after = channels::reload) { api.system.setChannel(ch.id, on) } },
        onTelegramChat = { id -> actions.run("tg-chat", if (id.isBlank()) "Chat ID cleared" else "Chat ID saved", channels::reload) { api.system.setTelegramChat(id) } },
        onSignIn = { nav.to(SettingsPage.SignIn.route) },
        onPref = { key, v ->
            val next = (prefs.valueOrNull.orEmpty()) + (key to v)
            local = next
            actions.run("prefs") { api.system.saveSettings(SettingsChange(notifyPrefs = next)) }
        },
        onCloseNote = actions::clear,
        onBack = { nav.back() },
    )
}

@Composable
fun NotificationsScreen(state: NotificationsState, onChannel: (NotifyChannel, Boolean) -> Unit = { _, _ -> }, onPref: (String, String) -> Unit = { _, _ -> }, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {}, onTelegramChat: (String) -> Unit = {}, onSignIn: () -> Unit = {}) {
    SettingsPageFrame(SettingsPage.Notifications, state.note, onCloseNote, onBack) {
        ScrollBody {
            Group("Notification channels", detail = notifyChannelsDetail(state.channels.valueOrNull.orEmpty())) {
                when (val l = state.channels) {
                    Load.Loading -> Text("Loading…", style = CrundiType.Small)
                    is Load.Failed -> Text(l.message, style = CrundiType.Small.copy(color = CrundiColors.Red))
                    // The Crundi inbox comes first and is always on: its switch shows on and cannot move.
                    is Load.Ready -> for (ch in l.value) {
                        CrundiSwitchRow(
                            ch.label, ch.alwaysOn || (ch.enabled && ch.available), { if (ch.available && !ch.alwaysOn) onChannel(ch, it) },
                            detail = (if (ch.available) ch.describe else ch.unavailableReason.ifEmpty { ch.describe.ifEmpty { "Not available here" } }),
                            modifier = Modifier.padding(horizontal = 0.dp),
                            enabled = ch.available && !ch.alwaysOn,
                        )
                        ch.telegram?.let { TelegramChannelPart(it, state.busy == "tg-chat", onTelegramChat, onSignIn) }
                    }
                }
            }
            Text(
                "Always sends every time; When away only while you are not looking at Crundi; Never is off.",
                style = CrundiType.Small, modifier = Modifier.padding(horizontal = Dimens.ScreenPad, vertical = 4.dp),
            )
            when (val l = state.prefs) {
                Load.Loading -> LoadingState()
                is Load.Failed -> ErrorState(l.message)
                is Load.Ready -> for ((group, events) in NOTIFY_EVENTS.groupBy { it.group }) Group(group) {
                    for ((i, e) in events.withIndex()) {
                        if (i > 0) CrundiDivider()
                        Text(e.label, style = CrundiType.Body)
                        Segments(listOf("always" to "Always", "away" to "When away", "never" to "Never"), l.value[e.key] ?: e.default, { onPref(e.key, it) }, Modifier.fillMaxWidth())
                    }
                }
            }
        }
    }
}

/** The Telegram bot's state in words, and its colour: Not set up, Saved and waiting for a restart, Connected, Offline. */
fun telegramBotState(t: TelegramChannel): Pair<String, androidx.compose.ui.graphics.Color> = when {
    !t.tokenSet -> "Not set up" to CrundiColors.TextMuted
    t.restartRequired -> "Saved, waiting for a restart" to CrundiColors.Yellow
    t.botStatus == "connected" -> ("Connected" + if (t.botUsername.isNotEmpty()) " as @${t.botUsername}" else "") to CrundiColors.Green
    else -> "Offline" to CrundiColors.Red
}

/** Under the Telegram channel (a newer server): the bot's state, where it is set up, and the chat it sends to. */
@Composable
private fun TelegramChannelPart(t: TelegramChannel, busy: Boolean, onChat: (String) -> Unit, onSignIn: () -> Unit) {
    val (state, color) = telegramBotState(t)
    var chat by remember(t.chatId) { mutableStateOf(t.chatId) }
    Column(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            androidx.compose.foundation.layout.Box(Modifier.size(7.dp).clip(androidx.compose.foundation.shape.CircleShape).background(color))
            Text("Bot: $state · token ${if (t.tokenSet) "set" else "not set"}", style = CrundiType.Small.copy(color = CrundiColors.TextSecondary), modifier = Modifier.weight(1f))
            CrundiButton(if (t.tokenSet) "Edit under Sign-in" else "Set it up under Sign-in", onSignIn, kind = ButtonKind.Ghost)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CrundiTextField(chat, { chat = it.filter { c -> c.isDigit() || c == '-' }.take(21) }, Modifier.weight(1f), placeholder = "Chat ID (filled in when you send /start)", mono = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            CrundiButton("Save", { onChat(chat) }, enabled = !busy && chat != t.chatId)
        }
        Text("Where messages go. Send /start to the bot and it fills itself in, or enter it by hand.", style = CrundiType.Small)
    }
}

/** The channels' explanation, as the web's: with an inbox (always on) it says so; an older server has none. */
fun notifyChannelsDetail(channels: List<NotifyChannel>): String =
    if (channels.any { it.alwaysOn }) "Which of these get told. Everything for you lands in the Crundi inbox first, and it is always on; turn on as many of the others as you like, or none at all. The list below decides which events are worth telling you about."
    else "Which of these get told. Turn on as many as you like, or none at all. The list below decides which events are worth telling you about."

// ─── System prompt ───

data class PromptState(
    val settings: Load<ServerSettings> = Load.Loading,
    val project: String? = null,
    val projectPrompt: String = "",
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
    val settings = rememberLoad { api.system.settings() }
    val projects = rememberLoad { api.projects.list() }
    val project = shell.currentProject
    PromptScreen(
        PromptState(settings.value, project, projects.value.valueOrNull?.firstOrNull { it.alias == project }?.systemPrompt.orEmpty(), actions.busy, actions.note),
        onSave = { all, mine ->
            actions.run("save", "System prompt saved", after = { settings.reload(); projects.reload() }) {
                api.system.saveSettings(SettingsChange(systemPrompt = all))
                if (project != null && mine != null) api.projects.setSystemPrompt(project, mine)
            }
        },
        onCloseNote = actions::clear,
        onBack = { nav.back() },
    )
}

@Composable
fun PromptScreen(state: PromptState, onSave: (String, String?) -> Unit = { _, _ -> }, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {}) {
    SettingsPageFrame(SettingsPage.Prompt, state.note, onCloseNote, onBack) {
        when (val l = state.settings) {
            Load.Loading -> LoadingState()
            is Load.Failed -> ErrorState(l.message)
            is Load.Ready -> {
                var all by remember(l.value.systemPrompt) { mutableStateOf(l.value.systemPrompt) }
                var mine by remember(state.projectPrompt) { mutableStateOf(state.projectPrompt) }
                val max = l.value.systemPromptMax
                ScrollBody {
                    Text(
                        "Added to every chat and terminal Crundi starts, after its own description of this machine and the tools available here. Scheduled jobs get only that description, so an edit here cannot change what an unattended job does.",
                        style = CrundiType.Small, modifier = Modifier.padding(horizontal = Dimens.ScreenPad, vertical = 6.dp),
                    )
                    Group("Everywhere", detail = "Applies to every project.") {
                        CrundiTextField(all, { all = it.take(max) }, placeholder = "e.g. Prefer small commits. Ask before installing anything globally.", singleLine = false, minLines = 4, maxLines = 12)
                        Text("${all.length} / $max", style = CrundiType.Meta)
                    }
                    if (state.project != null) Group("Just ${state.project}", detail = "Read last, so it wins where it disagrees with the box above.") {
                        CrundiTextField(mine, { mine = it.take(max) }, placeholder = "e.g. This repo deploys on merge to main. Never push directly.", singleLine = false, minLines = 4, maxLines = 12)
                    } else Text("Open a project to give it its own additional prompt.", style = CrundiType.Small, modifier = Modifier.padding(horizontal = Dimens.ScreenPad, vertical = 6.dp))
                    Text(
                        "Takes effect for new conversations. A chat already open keeps the wording it started with.",
                        style = CrundiType.Small, modifier = Modifier.padding(horizontal = Dimens.ScreenPad, vertical = 6.dp),
                    )
                    Row(Modifier.fillMaxWidth().padding(horizontal = Dimens.ScreenPad, vertical = 8.dp), horizontalArrangement = Arrangement.End) {
                        CrundiButton("Save prompts", { onSave(all, if (state.project != null) mine else null) }, kind = ButtonKind.Primary, icon = "check", enabled = state.busy != "save")
                    }
                }
            }
        }
    }
}

// ─── Usage warm-up and idle panes ───

data class GeneralState(val settings: Load<ServerSettings> = Load.Loading, val busy: String? = null, val note: Actions.Note? = null)

@Composable
fun GeneralRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val actions = rememberActions()
    val settings = rememberLoad { api.system.settings() }
    GeneralScreen(
        GeneralState(settings.value, actions.busy, actions.note),
        onWarmup = { on ->
            actions.run("warm", if (on) "Crundi will keep the 5-hour window warm" else "Window warm-up off", settings::reload) { api.system.saveSettings(SettingsChange(limitWarmup = on)) }
        },
        onAutoPark = { m ->
            actions.run("park", if (m == 0) "Idle panes stay open" else "Idle panes close after $m minutes", settings::reload) { api.system.saveSettings(SettingsChange(autoParkMinutes = m)) }
        },
        onCloseNote = actions::clear,
        onBack = { nav.back() },
    )
}

@Composable
fun GeneralScreen(state: GeneralState, onWarmup: (Boolean) -> Unit = {}, onAutoPark: (Int) -> Unit = {}, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {}) {
    var confirmOff by remember { mutableStateOf(false) }
    SettingsPageFrame(SettingsPage.General, state.note, onCloseNote, onBack) {
        when (val l = state.settings) {
            Load.Loading -> LoadingState()
            is Load.Failed -> ErrorState(l.message)
            is Load.Ready -> {
                val s = l.value
                val warm = s.limitWarmup
                val on = (warm?.get("enabled") as? JsonPrimitive)?.booleanOrNull == true
                ScrollBody {
                    Group("Usage") {
                        CrundiSwitchRow("Keep the 5-hour window warm", on, { if (!it && s.queuedLimitReset > 0) confirmOff = true else onWarmup(it) }, modifier = Modifier.padding(horizontal = 0.dp))
                        Text(
                            "Claude's 5-hour allowance is a rolling window that starts on your first message, so beginning real work also starts the clock, and it can run out mid-session. When on, Crundi checks about once a minute and, if the window has lapsed while you were idle, sends a one-word message to open the next one. Never while a session is working, and never if your own work already opened a window.",
                            style = CrundiType.Small,
                        )
                        val last = (warm?.get("lastWarmResult") as? JsonPrimitive)?.contentOrNull.orEmpty()
                        val lastAt = Fmt.iso((warm?.get("lastWarmAt") as? JsonPrimitive)?.contentOrNull)
                        if (last.isNotEmpty()) Text("Last: $last · ${Fmt.date(lastAt)}", style = CrundiType.Meta)
                        val reset = Fmt.iso((warm?.get("lastKnownReset") as? JsonPrimitive)?.contentOrNull)
                        if (reset > 0) Text(if (reset > System.currentTimeMillis()) "Current window resets ${Fmt.date(reset)}" else "No window open · last one ended ${Fmt.date(reset)}", style = CrundiType.Meta)
                    }
                    Group("Idle panes") {
                        var text by remember(s.autoParkMinutes) { mutableStateOf(s.autoParkMinutes.toString()) }
                        var error by remember { mutableStateOf<String?>(null) }
                        Text("Close idle panes after (minutes)", style = CrundiType.Body)
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            CrundiTextField(text, { t -> text = t.filter(Char::isDigit).take(5); error = null }, Modifier.weight(1f), mono = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
                            CrundiButton("Save", {
                                val m = text.toIntOrNull() ?: -1
                                if (m != 0 && m < s.autoParkMin) error = "Use 0 to turn it off, or ${s.autoParkMin} minutes or more" else onAutoPark(m)
                            }, kind = ButtonKind.Primary, enabled = state.busy != "park")
                        }
                        error?.let { Text(it, style = CrundiType.Small.copy(color = CrundiColors.Red)) }
                        Text(
                            "A chat or Claude terminal with nothing going on closes once you have also been away this long. It keeps its place, shows what it was, and Resume picks the conversation back up. 0 turns it off; otherwise at least ${s.autoParkMin}. Shells are never closed for being idle. After a restart, every pane that was open comes back the same way.",
                            style = CrundiType.Small,
                        )
                    }
                }
                val n = s.queuedLimitReset
                if (confirmOff) CrundiDialog("Turn off window warm-up?", { confirmOff = false },
                    message = (if (n == 1) "1 scheduled message is" else "$n scheduled messages are") + " waiting to send when the limit resets. Warm-up is what notices the reset, so turning it off clears " + (if (n == 1) "it." else "them."),
                    confirm = "Turn off", danger = true, onConfirm = { confirmOff = false; onWarmup(false) })
            }
        }
    }
}

// ─── Configuration (the server's .env) ───

data class EnvField(val key: String, val label: String, val placeholder: String, val hint: String, val secret: Boolean = false, val required: Boolean = false)

val ENV_FIELDS = listOf(
    EnvField("TELEGRAM_BOT_TOKEN", "Telegram bot token", "123456:ABC-DEF...", "Optional. From @BotFather. Telegram is one notification channel (and a way to sign in); Crundi runs fully without it, and everything for you lands in its own inbox.", secret = true),
    EnvField("ALLOWED_USERNAME", "Allowed username", "your-telegram-username", "With a bot token: the Telegram user who may sign in with it and receive its messages."),
    EnvField(CHAT_ID, "Telegram chat ID", "(set when you send /start to the bot)", "Where the Telegram channel sends. Found when you send /start, or enter it by hand."),
    EnvField("PROJECTS_DIR", "Projects directory", "/home/you/projects", "Single mode: subfolders are found by themselves. Leave empty for multi mode (add projects one by one)."),
    EnvField("WEB_PORT", "Web port", "0 (auto)", "Port for the web UI. 0 picks one."),
    EnvField("CLOUDFLARE_TUNNEL_TOKEN", "Cloudflare tunnel token", "(optional)", "For a lasting custom domain. Leave empty for a random quick tunnel.", secret = true),
    EnvField("CLOUDFLARE_TUNNEL_URL", "Cloudflare tunnel URL", "https://crundi.example.com", "Your public tunnel URL (used with the named tunnel token above)."),
    EnvField("DATA_DIR", "Data directory", "(default: platform app dir)", "Where Crundi keeps its data. Leave empty for the default."),
)

/** Not a .env key: the Telegram chat ID is saved beside the settings (chatId). */
const val CHAT_ID = "chatId"

/** The Configuration fields that move to Sign-in > Telegram and Notifications on a server that has them there. */
val TELEGRAM_KEYS = setOf("TELEGRAM_BOT_TOKEN", "ALLOWED_USERNAME", CHAT_ID)

object ConfigRules {
    /** Telegram is optional: a bot token and an allowed username together, or neither. Null when that holds. */
    fun telegramError(values: Map<String, String>): String? {
        val token = values["TELEGRAM_BOT_TOKEN"].orEmpty().isNotBlank()
        val user = values["ALLOWED_USERNAME"].orEmpty().isNotBlank()
        return if (token != user) "For Telegram, give both the bot token and the allowed username, or leave both empty." else null
    }
}

/**
 * [telegramElsewhere]: the server edits the Telegram bot under Sign-in and
 * its chat under Notifications (it sends AuthConfig.telegramBot), so these
 * fields are left out here. An older server keeps them here.
 */
data class ConfigState(val settings: Load<ServerSettings> = Load.Loading, val restartRequired: Boolean = false, val busy: String? = null, val note: Actions.Note? = null, val telegramElsewhere: Boolean = false) {
    val fields: List<EnvField> get() = if (telegramElsewhere) ENV_FIELDS.filter { it.key !in TELEGRAM_KEYS } else ENV_FIELDS
}

@Composable
fun ConfigRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val actions = rememberActions()
    val settings = rememberLoad { api.system.settings() }
    // Where the Telegram bot is edited: Sign-in on a newer server, here on an older one.
    val auth = rememberLoad { api.auth.config() }
    var restart by remember { mutableStateOf(false) }
    val elsewhere = auth.value.valueOrNull?.telegramBot != null
    ConfigScreen(
        ConfigState(if (auth.value is Load.Loading) Load.Loading else settings.value, restart, actions.busy, actions.note, elsewhere),
        onSave = { values ->
            val bad = if (elsewhere) null else ConfigRules.telegramError(values)
            if (bad != null) actions.note = Actions.Note(bad, true)
            else actions.run("save", "Settings saved. Restart required for changes to take effect.", settings::reload) {
                // Keys left out are kept by the server: on a newer one the Telegram ones are not sent at all.
                val change = if (elsewhere) SettingsChange(env = values - TELEGRAM_KEYS) else SettingsChange(env = values - CHAT_ID, chatId = values[CHAT_ID].orEmpty().trim())
                restart = api.system.saveSettings(change).restartRequired
            }
        },
        onSignIn = { nav.to(SettingsPage.SignIn.route) },
        onRestartPage = { nav.to(SettingsPage.Server.route) },
        onCloseNote = actions::clear,
        onBack = { nav.back() },
    )
}

@Composable
fun ConfigScreen(state: ConfigState, onSave: (Map<String, String>) -> Unit = {}, onRestartPage: () -> Unit = {}, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {}, onSignIn: () -> Unit = {}) {
    SettingsPageFrame(SettingsPage.Config, state.note, onCloseNote, onBack) {
        when (val l = state.settings) {
            Load.Loading -> LoadingState()
            is Load.Failed -> ErrorState(l.message)
            is Load.Ready -> {
                val fields = state.fields
                val values = remember(l.value, fields) {
                    androidx.compose.runtime.mutableStateMapOf<String, String>().apply {
                        for (f in fields) put(f.key, if (f.key == CHAT_ID) l.value.chatId else l.value.settings[f.key].orEmpty())
                    }
                }
                ScrollBody {
                    if (l.value.envPath.isNotEmpty()) Text("Changes are saved to ${l.value.envPath}", style = CrundiType.Meta, modifier = Modifier.padding(horizontal = Dimens.ScreenPad, vertical = 6.dp))
                    if (state.restartRequired) Banner("Saved: restart the server for it to take effect.", Modifier.padding(horizontal = Dimens.ScreenPad, vertical = 6.dp).fillMaxWidth(), BadgeKind.Warn, "alert-triangle")
                    Group("Server configuration") {
                        for ((i, f) in fields.withIndex()) {
                            if (i > 0) CrundiDivider()
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(f.label, style = CrundiType.Body)
                                if (f.required) StatusBadge("required")
                            }
                            CrundiTextField(values[f.key].orEmpty(), { values[f.key] = it }, placeholder = f.placeholder, mono = true, password = f.secret)
                            Text(f.hint, style = CrundiType.Small)
                        }
                    }
                    if (state.telegramElsewhere) Row(Modifier.fillMaxWidth().padding(horizontal = Dimens.ScreenPad, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Telegram is one sign-in method and one notification channel: its bot is set under Sign-in, and where it sends under Notifications.", style = CrundiType.Small, modifier = Modifier.weight(1f))
                        CrundiButton("Sign-in", onSignIn, icon = "key")
                    }
                    Row(Modifier.fillMaxWidth().padding(horizontal = Dimens.ScreenPad, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                        if (state.restartRequired) CrundiButton("Restart server…", onRestartPage, icon = "rotate-ccw")
                        CrundiButton("Save", { onSave(values.toMap()) }, kind = ButtonKind.Primary, icon = "check", enabled = state.busy != "save")
                    }
                }
            }
        }
    }
}
