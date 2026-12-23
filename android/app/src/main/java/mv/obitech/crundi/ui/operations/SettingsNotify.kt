package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.NotifyChannel
import mv.obitech.crundi.api.model.SettingsChange
import mv.obitech.crundi.api.model.TelegramChannel
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices

/** An event worth telling, its words (the web's), and when it is told until the person says otherwise. */
data class NotifyEvent(val key: String, val label: String, val default: String)

private const val FACTORY = "factory"

val NOTIFY_EVENTS = listOf(
    NotifyEvent("finished", "Claude finishes", "away"),
    NotifyEvent("needsInput", "Claude needs an answer", "away"),
    NotifyEvent("kanbanTask", "A Kanban card changes column", "never"),
    NotifyEvent("kanbanSubtask", "A sub task is ticked", "never"),
    NotifyEvent("scheduleRun", "A schedule runs", "away"),
    NotifyEvent("scheduledChat", "A scheduled chat has its result", "always"),
    NotifyEvent(FACTORY, "A factory run starts, needs you or ends", "always"),
    NotifyEvent("serviceDown", "A service stops or crashes", "always"),
    NotifyEvent("serviceUp", "A service starts", "away"),
    NotifyEvent("forwardDown", "A watched forward goes down", "always"),
    NotifyEvent("forwardUp", "A watched forward is back", "away"),
    NotifyEvent("mindmapAdd", "A mindmap node is added", "never"),
    NotifyEvent("mindmapDelete", "A mindmap node is deleted", "never"),
    NotifyEvent("browserLaunch", "Claude opens a browser", "never"),
    NotifyEvent("browserStop", "A browser of Claude’s closes", "never"),
    NotifyEvent("secretRequest", "A secret is asked for", "always"),
    NotifyEvent("collabPermission", "A collaborator’s Claude asks for permission", "away"),
    NotifyEvent("updateAvailable", "A new Claude Code version is out", "away"),
    NotifyEvent("limitReset", "A usage limit resets", "always"),
)

/** The events this server tells: one that does not send the factory setting has none to change. */
fun notifyEvents(prefs: Map<String, String>): List<NotifyEvent> = NOTIFY_EVENTS.filter { it.key != FACTORY || FACTORY in prefs }

private val WHEN = listOf(DsOption("always", "Always"), DsOption("away", "When away"), DsOption("never", "Never"))

data class NotificationsState(
    val channels: Load<List<NotifyChannel>> = Load.Loading,
    val prefs: Load<Map<String, String>> = Load.Loading,
    val note: Actions.Note? = null,
    val busy: String? = null,
    /** Why a row of When was refused, by its event. */
    val refused: Map<String, String> = emptyMap(),
)

@Composable
fun NotificationsRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val open = rememberSettingsOpen()
    val actions = rememberActions()
    val channels = rememberLoad(what = "the notification settings") { api.system.channels() }
    val settings = rememberLoad { api.system.settings() }
    val scope = rememberCoroutineScope()
    // What was picked here, over what the server had; each row is saved, and refused, on its own.
    val picked = remember { mutableStateMapOf<String, String>() }
    val refused = remember { mutableStateMapOf<String, String>() }
    val prefs: Load<Map<String, String>> = when (val s = settings.value) {
        is Load.Ready -> Load.Ready(s.value.notifyPrefs + picked); is Load.Failed -> s; Load.Loading -> Load.Loading
    }
    NotificationsScreen(
        NotificationsState(channels.value, prefs, actions.note, actions.busy, refused.toMap()),
        onChannel = { ch, on -> actions.run(ch.id, after = channels::reload) { api.system.setChannel(ch.id, on) } },
        onTelegramChat = { id -> api.system.setTelegramChat(id); channels.reload() },
        onOpen = open,
        onPref = { key, v ->
            val was = prefs.valueOrNull?.get(key)
            picked[key] = v; refused -= key
            scope.launch {
                try { api.system.saveSettings(SettingsChange(notifyPrefs = mapOf(key to v))) } catch (e: ApiException) {
                    // Refused: this row goes back to what the server has, unless something else was picked meanwhile.
                    if (picked[key] == v) { if (was == null) picked -= key else picked[key] = was; refused[key] = errorText(e) }
                }
            }
        },
        onRetry = { channels.reload(); settings.reload() },
        onCloseNote = actions::clear,
        onBack = { nav.back() },
    )
}

@Composable
fun NotificationsScreen(
    state: NotificationsState, onChannel: (NotifyChannel, Boolean) -> Unit = { _, _ -> }, onPref: (String, String) -> Unit = { _, _ -> }, onRetry: () -> Unit = {},
    onCloseNote: () -> Unit = {}, onBack: () -> Unit = {}, onTelegramChat: suspend (String) -> Unit = {}, onOpen: (SettingsPage) -> Unit = {},
) {
    var chat by remember { mutableStateOf<TelegramChannel?>(null) }
    SettingsPageFrame(SettingsPage.Notifications, state.note, onCloseNote, onBack) {
        SettingsLoaded(state.channels, "the notification settings", onRetry) { list ->
            SettingsLoaded(state.prefs, "the notification settings", onRetry) { prefs ->
                SettingsColumn {
                    SettingsPart("Where") {
                        SettingsCard {
                            for (ch in list) {
                                val desc = if (ch.alwaysOn) ch.describe.removePrefix("Always on.").trim() else if (ch.available) ch.describe else ch.unavailableReason.ifEmpty { ch.describe }
                                // The Crundi inbox is always on: nothing to switch.
                                if (ch.alwaysOn) DsSettingRow(ch.label, desc = desc, value = "Always on")
                                else DsSettingSwitch(ch.label, ch.enabled && ch.available, { onChannel(ch, it) }, desc = desc, enabled = ch.available && state.busy != ch.id)
                                ch.telegram?.let { t ->
                                    DsSettingRow("Telegram bot", value = telegramBotState(t), onClick = { onOpen(SettingsPage.SignIn) })
                                    DsSettingRow("Telegram chat", value = t.chatId.ifEmpty { "Not set" }, onClick = { chat = t })
                                }
                                // Whether this phone lets them through is the phone's own page.
                                if (ch.id == "mobile") DsSettingRow("Check this phone", onClick = { onOpen(SettingsPage.Device) })
                            }
                        }
                    }
                    SettingsPart("When", note = "When away: only while no Crundi window has your attention.") {
                        SettingsCard {
                            for (e in notifyEvents(prefs)) DsSettingRow(e.label, error = state.refused[e.key]) {
                                DsSelect(prefs[e.key] ?: e.default, WHEN, { onPref(e.key, it) }, Modifier.fillMaxWidth(), label = e.label, height = dsFieldHeight())
                            }
                        }
                    }
                }
            }
        }
    }
    chat?.let { t ->
        var id by remember(t) { mutableStateOf(t.chatId) }
        val send = rememberFormSend()
        SettingsForm("Telegram chat", "Save", { send.go({ chat = null }) { onTelegramChat(id) } }, { chat = null }, send.busy, send.error) {
            SettingsField("Chat ID", "Where the messages go. Send /start to the bot and it fills itself in.") {
                DsSmallField(
                    id, { v -> id = v.filter { it.isDigit() || it == '-' }.take(21) }, Modifier.fillMaxWidth(), mono = true, height = dsFieldHeight(),
                    keyboard = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
            }
        }
    }
}

/** The Telegram bot's state in words. */
fun telegramBotState(t: TelegramChannel): String = when {
    !t.tokenSet -> "Not set up"
    t.restartRequired -> "Saved, waiting for a restart"
    t.botStatus == "connected" -> "Connected" + if (t.botUsername.isNotEmpty()) " as @${t.botUsername}" else ""
    else -> "Offline"
}
