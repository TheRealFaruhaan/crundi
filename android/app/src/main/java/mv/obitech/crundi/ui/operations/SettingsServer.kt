package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import mv.obitech.crundi.api.model.ClaudeUpdate
import mv.obitech.crundi.api.model.ServerSettings
import mv.obitech.crundi.api.model.SettingsChange
import mv.obitech.crundi.api.model.UpdateInfo
import mv.obitech.crundi.api.model.UpdateStatus
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsSecretField
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsDimens

// ─── Server › Updates ───

data class ServerPageState(
    val update: Load<UpdateStatus> = Load.Loading,
    val claude: Load<ClaudeUpdate> = Load.Loading,
    val busy: String? = null,
    val note: Actions.Note? = null,
    val now: Long = System.currentTimeMillis(),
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

/** The page's sentences, the web's word for word (crundi-settings.js, Updates). */
object UpdateWords {
    fun crundi(u: UpdateInfo, now: Long = System.currentTimeMillis()): String = when {
        u.applying -> "Updating. The server restarts by itself."
        u.available && u.channel == "dev" -> if (u.latestKind == "production") "Production release ${u.latest} is available" else "Dev build ${u.latest} is available"
        u.available -> "${u.latest} is available"
        u.error.isNotEmpty() -> "The last check failed: ${u.error}"
        else -> "Up to date" + if (u.checkedAt > 0) ", checked ${SettingsWhen.at(u.checkedAt, now)}" else ""
    }

    fun claude(c: ClaudeUpdate, installing: Boolean): String = when {
        installing || c.applying -> "Installing. This can take a minute."
        c.installed.isEmpty() -> "Not installed, or not on the server’s PATH"
        c.error.isNotEmpty() -> "The last check failed: ${c.error}"
        c.available -> "${c.latest} is available"
        else -> "Up to date"
    }

    /** Crundi's row: nothing while the notice over it says it. */
    fun crundiRow(u: UpdateInfo, now: Long): String? = if (u.applying || (u.available && u.blocker.isEmpty())) null else crundi(u, now)

    /** Claude Code's row, the same way. */
    fun claudeRow(c: ClaudeUpdate, installing: Boolean): String? = if (c.available && c.canUpdate && c.error.isEmpty() && c.installed.isNotEmpty() && !installing && !c.applying) null else claude(c, installing)

    /** What is worth saying under Claude Code's row, and whether it is a warning. */
    fun claudeNotes(c: ClaudeUpdate): List<Pair<String, Boolean>> = buildList {
        if (!c.canUpdate && c.blocker.isNotEmpty()) add(c.blocker to true)
        else if (c.needsSudo) add("Installed for the whole system, so updating uses sudo. That is why Claude Code cannot update itself here." to false)
        if (c.runningBeyondTested && !(c.available && c.canUpdate && c.beyondTested)) add("Newer than the ${c.tested} this Crundi was tested with." to true)
        else if (c.tested.isNotEmpty() && !(c.available && c.beyondTested)) add("This Crundi was tested with ${c.tested}." to false)
        (c.lastResult as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() }?.let { add(it to false) }
    }
}

/** How often the page asks again while an update is running (the web page's interval). */
private const val UPDATE_POLL_MS = 5_000L

/** The last part of the update's log, as much as the web shows. */
private const val UPDATE_LOG_MAX = 4_000

@Composable
fun ServerPageRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val actions = rememberActions()
    val update = rememberLoad { api.system.update() }
    val claude = rememberLoad { api.system.claude() }
    // Asked of GitHub and npm again; a check that failed says so and keeps what was shown.
    val check: suspend () -> Unit = { update.state.value = Load.Ready(api.system.update(true)) }
    val checkClaude: suspend () -> Unit = { claude.state.value = Load.Ready(api.system.claude(true)) }
    // While an update runs the server restarts underneath: keep asking, as the web page does, so the
    // new version, or why the update stopped, shows by itself. A failed answer keeps what was shown.
    val applying = update.value.valueOrNull?.update?.applying == true
    if (applying) PollWhileShown(UPDATE_POLL_MS) { update.reload() }
    ServerPageScreen(
        ServerPageState(update.value, claude.value, actions.busy, actions.note),
        ServerPageEvents(
            onCheck = { actions.run("check") { check() } },
            onApply = { actions.run("apply", "Updating to ${update.value.valueOrNull?.update?.latest}", update::reload) { api.system.applyUpdate() } },
            onChannel = { c -> actions.run("channel") { api.system.setUpdateChannel(c); check() } },
            onRestart = { actions.run("restart", "Restarting…") { api.system.restart() } },
            onCheckClaude = { actions.run("check-claude") { checkClaude() } },
            onUpdateClaude = { v ->
                val beyond = claude.value.valueOrNull?.beyondTested == true
                actions.run("claude", "Claude Code updated to $v") { api.system.updateClaude(v, allowBeyondTested = beyond); checkClaude() }
            },
            onCloseNote = actions::clear,
            onBack = { nav.back() },
        ),
    )
}

/** Restart, asked first: what it ends, and that it comes back. */
fun restartQuestion(onYes: () -> Unit) = question(
    "Restart the server?", "This ends every running chat and terminal on it. It comes back by itself in a few seconds.", "Restart", danger = true, icon = "rotate-ccw", onYes = onYes,
)

@Composable
fun ServerPageScreen(state: ServerPageState, events: ServerPageEvents = ServerPageEvents()) {
    var ask by remember { mutableStateOf<SettingsQuestion?>(null) }
    val s = state.update.valueOrNull
    val u = s?.update
    SettingsPageFrame(SettingsPage.Server, state.note, events.onCloseNote, events.onBack) {
        SettingsColumn {
            if (u != null && (u.applying || u.available)) Stack {
                if (u.applying) DsAlertLine(DsAlertTone.Info, "Updating Crundi. Every chat and terminal on it ends when it restarts.", icon = "download")
                else if (u.available && u.blocker.isNotEmpty()) DsAlertLine(DsAlertTone.Warn, u.blocker)
                else if (u.available) DsAlertLine(
                    DsAlertTone.Info, "Crundi ${u.latest} is available", icon = "download", actionLabel = "Update", actionBusy = state.busy == "apply",
                    onAction = {
                        ask = question("Update the server now?", "Crundi restarts when it finishes, which ends every running chat and terminal on it.", "Update", danger = true, icon = "download", onYes = events.onApply)
                    },
                )
            }
            Stack {
                SettingsCard {
                    DsSettingRow(
                        if (u == null) "Crundi" else "Crundi ${u.current}", enabled = u?.applying != true,
                        desc = when (val l = state.update) { Load.Loading -> "Checking…"; is Load.Failed -> "Could not check: ${l.message}"; is Load.Ready -> UpdateWords.crundiRow(l.value.update, state.now) },
                    ) { DsButton("Check", events.onCheck, busy = state.busy == "check") }
                    if (u != null) DsSettingRow(
                        "Release channel",
                        // On production while running a dev build nothing older is installed: said, or no update looks like a fault.
                        desc = if (u.channel != "dev" && u.currentIsDev && !u.available) "This server runs a dev build. Updates come again once a production release is newer than ${u.current}." else null,
                    ) {
                        DsSegmented(CHANNELS.map { it.second }, CHANNELS.indexOfFirst { it.first == u.channel }.coerceAtLeast(0), { i ->
                            val c = CHANNELS[i].first
                            if (c == u.channel) Unit
                            // Nothing ever installs an older version, so leaving production is said before it, not found out after it.
                            else if (c == "dev") ask = question(
                                "Switch this server to dev releases?", "Dev builds are previews of what is coming and may be less stable.", "Switch to dev",
                                note = "You cannot go back to production until a production release newer than your dev build is out: Crundi never installs an older version. A newer production release is always offered on the dev channel too.",
                            ) { events.onChannel("dev") }
                            else events.onChannel(c)
                        }, enabled = state.busy != "channel")
                    }
                    if (s?.canRestart == true) DsSettingRow("Restart", desc = "Some settings, like the port and the Telegram bot, are read when the server starts.") {
                        DsButton("Restart", { ask = restartQuestion(events.onRestart) }, icon = "rotate-ccw", busy = state.busy == "restart")
                    }
                }
                if (u != null) {
                    // An update that did not finish: the server's sentence as it is.
                    val failed = u.failure?.reason?.takeIf { !u.applying && it.isNotEmpty() }
                    if (failed != null) DsAlertLine(DsAlertTone.Bad, failed)
                    if ((u.applying || failed != null) && s.log.isNotEmpty()) DsOutputBox(s.log.takeLast(UPDATE_LOG_MAX))
                    if (u.available && u.notesUrl.isNotEmpty()) SettingsLink("Release notes", u.notesUrl)
                }
            }
            val c = state.claude.valueOrNull
            val installing = state.busy == "claude" || c?.applying == true
            if (c != null && c.available && c.canUpdate && !installing) DsAlertLine(
                if (c.beyondTested) DsAlertTone.Warn else DsAlertTone.Info,
                "Claude Code ${c.latest} is available" + if (c.beyondTested) ", newer than the ${c.tested} this Crundi was tested with" else "",
                icon = if (c.beyondTested) null else "download", actionLabel = "Update",
                onAction = {
                    if (!c.beyondTested) events.onUpdateClaude(c.latest)
                    else ask = question(
                        "Install Claude Code ${c.latest}?", "It is newer than the version this Crundi was tested with. Every chat and terminal runs on Claude Code, so a problem there affects all of them.",
                        "Install it anyway", danger = true,
                    ) { events.onUpdateClaude(c.latest) }
                },
            )
            Stack {
                SettingsCard {
                    DsSettingRow(
                        "Claude Code" + (c?.installed?.takeIf { it.isNotEmpty() }?.let { " $it" } ?: ""), enabled = !installing,
                        desc = when (val l = state.claude) { Load.Loading -> "Checking…"; is Load.Failed -> "Could not check: ${l.message}"; is Load.Ready -> UpdateWords.claudeRow(l.value, installing) },
                    ) { DsButton("Check", events.onCheckClaude, busy = state.busy == "check-claude") }
                }
                if (c != null) for ((text, warn) in UpdateWords.claudeNotes(c)) SettingsWords(text, tone = if (warn) DsAlertTone.Warn else DsAlertTone.Info)
            }
        }
    }
    SettingsAsk(ask) { ask = null }
}

private val CHANNELS = listOf("production" to "Production", "dev" to "Dev")

/** Things of one part, 8 apart. */
@Composable
internal fun Stack(content: @Composable () -> Unit) = Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) { content() }

// ─── Server › Configuration (the server's .env) ───

data class EnvField(val key: String, val label: String, val placeholder: String, val hint: String, val secret: Boolean = false)

val ENV_FIELDS = listOf(
    EnvField("TELEGRAM_BOT_TOKEN", "Telegram bot token", "123456:ABC-DEF...", "From @BotFather. Optional.", secret = true),
    EnvField("ALLOWED_USERNAME", "Allowed Telegram username", "your-username", "Who may sign in with it and gets its messages."),
    EnvField(CHAT_ID, "Telegram chat ID", "Filled in when you send /start to the bot", ""),
    EnvField("PROJECTS_DIR", "Projects folder", "/home/you/projects", "Every folder in it is a project. Empty: projects are added one by one."),
    EnvField("WEB_PORT", "Web port", "0", "0 picks a free one."),
    EnvField("CLOUDFLARE_TUNNEL_TOKEN", "Cloudflare tunnel token", "Optional", "For your own domain. Empty: a quick tunnel with a random address.", secret = true),
    EnvField("CLOUDFLARE_TUNNEL_URL", "Cloudflare tunnel URL", "https://crundi.example.com", "The address that token serves."),
    EnvField("DATA_DIR", "Data folder", "The default folder", "Where Crundi keeps its data."),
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
        return if (token != user) "Give both the bot token and the username, or leave both empty" else null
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
    val settings = rememberLoad(what = "the settings") { api.system.settings() }
    // Where the Telegram bot is edited: Sign-in on a newer server, here on an older one.
    val auth = rememberLoad { api.auth.config() }
    var restart by remember { mutableStateOf(false) }
    val elsewhere = auth.value.valueOrNull?.telegramBot != null
    ConfigScreen(
        ConfigState(if (auth.value is Load.Loading) Load.Loading else settings.value, restart, actions.busy, actions.note, elsewhere),
        onSave = { values ->
            val bad = if (elsewhere) null else ConfigRules.telegramError(values)
            if (bad != null) actions.note = Actions.Note(bad, true)
            else actions.run("save", "Saved", settings::reload) {
                // Keys left out are kept by the server: on a newer one the Telegram ones are not sent at all.
                val change = if (elsewhere) SettingsChange(env = values - TELEGRAM_KEYS) else SettingsChange(env = values - CHAT_ID, chatId = values[CHAT_ID].orEmpty().trim())
                restart = api.system.saveSettings(change).restartRequired
            }
        },
        onRestart = { actions.run("restart", "Restarting…") { api.system.restart() } },
        onRetry = settings::reload,
        onCloseNote = actions::clear,
        onBack = { nav.back() },
    )
}

@Composable
fun ConfigScreen(state: ConfigState, onSave: (Map<String, String>) -> Unit = {}, onRestart: () -> Unit = {}, onRetry: () -> Unit = {}, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {}) {
    var ask by remember { mutableStateOf<SettingsQuestion?>(null) }
    SettingsPageFrame(SettingsPage.Config, state.note, onCloseNote, onBack) {
        SettingsLoaded(state.settings, "the settings", onRetry) { s ->
            val fields = state.fields
            val values = remember(s, fields) {
                mutableStateMapOf<String, String>().apply { for (f in fields) put(f.key, if (f.key == CHAT_ID) s.chatId else s.settings[f.key].orEmpty()) }
            }
            SettingsUnsaved(fields.any { values[it.key].orEmpty() != if (it.key == CHAT_ID) s.chatId else s.settings[it.key].orEmpty() })
            SettingsColumn(foot = { DsButton("Save", { onSave(values.mapValues { it.value.trim() }) }, variant = DsButtonVariant.Primary, busy = state.busy == "save") }) {
                if (state.restartRequired) DsAlertLine(
                    DsAlertTone.Warn, "Saved. The server reads it when it starts.", actionLabel = "Restart", actionIcon = "rotate-ccw", actionBusy = state.busy == "restart",
                    onAction = { ask = restartQuestion(onRestart) },
                )
                SettingsPart(note = if (s.envPath.isEmpty()) null else "Saved in ${s.envPath}.") {
                    SettingsCard {
                        for (f in fields) DsSettingRow(f.label, desc = f.hint, stack = true) {
                            val v = values[f.key].orEmpty()
                            if (f.secret) DsSecretField(v, { values[f.key] = it }, Modifier.fillMaxWidth(), passphrase = true, placeholder = f.placeholder, eye = true)
                            else DsSmallField(v, { values[f.key] = it }, Modifier.fillMaxWidth(), placeholder = f.placeholder, mono = v.isNotEmpty() || ' ' !in f.placeholder, height = dsFieldHeight(), keyboard = PlainKeys)
                        }
                    }
                }
            }
        }
    }
    SettingsAsk(ask) { ask = null }
}
