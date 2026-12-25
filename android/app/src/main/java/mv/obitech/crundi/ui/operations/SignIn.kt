package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.AuthConfig
import mv.obitech.crundi.api.OAuthView
import mv.obitech.crundi.api.PasswordSet
import mv.obitech.crundi.api.TelegramBot
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.DsSecretField
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsDimens

/*
 * Access › Sign-in, as the web's: a password with an authenticator code,
 * Telegram, Google and GitHub, each a row with its switch and the form that
 * sets it up. Any one is enough, any mix can be on, and the server refuses to
 * turn off the last one (its words are shown). Google and GitHub must pass a
 * Test before they can be turned on: from the phone the provider opens in the
 * browser, and the page waits for the server to say how it went.
 *
 * An older server without GET /api/auth/config says so; one with it but
 * without Google and GitHub leaves those out.
 */

/** A provider as this page shows it. */
data class OAuthProvider(val key: String, val label: String, val account: String, val placeholder: String, val where: String, val go: String, val link: String)

val OAUTH_PROVIDERS = listOf(
    OAuthProvider(
        "google", "Google", "Allowed Google email", "you@gmail.com",
        "In the Google Cloud console, under APIs and Services, Credentials, make an OAuth client ID of the type Web application with this redirect address:", "Open Google Cloud",
        "https://console.cloud.google.com/apis/credentials",
    ),
    OAuthProvider(
        "github", "GitHub", "Allowed GitHub username", "your-username",
        "On GitHub, under Settings, Developer settings, OAuth Apps, make a new app with this callback address:", "Open GitHub",
        "https://github.com/settings/applications/new",
    ),
)

/** The rules the page shows, kept apart so they can be tested. */
object SignInRules {
    /** The switch can be moved: on (turning it off is the server's to refuse), or set up (and, for Google and GitHub, tested). */
    fun canSwitch(c: AuthConfig, method: String): Boolean = c.isOn(method) || when (method) {
        "telegram" -> c.telegramAvailable
        "password" -> c.passwordSet
        else -> c.oauth?.of(method)?.let { it.configured && it.verified } == true
    }

    /** A provider's row says where it stands (the web's words). */
    fun oauthStatus(o: OAuthView): String = when {
        !o.configured -> "Not set up"
        !o.verified -> "Saved. Test it to turn it on."
        else -> "For " + o.verifiedAs.ifEmpty { o.allowed } + if (o.idPinned) ", held to that account even if it is renamed" else ""
    }

    /** Telegram's row, on a server that keeps its bot here. */
    fun telegramStatus(t: TelegramBot): String = when {
        !t.tokenSet -> "Not set up"
        t.restartRequired -> "Saved. Restart Crundi to start the bot, then turn it on."
        t.status == "connected" -> "Bot " + (if (t.botUsername.isNotEmpty()) "@${t.botUsername} " else "") + "is connected, for " + (if (t.allowedUsername.isNotEmpty()) "@${t.allowedUsername}" else "the account you set")
        else -> "The bot is offline. Check its token, and that no other server uses it."
    }

    /** The least a password may have. */
    const val PASSWORD_MIN = 12

    /** The callback URL is the computer's own: it only works when signing in there. */
    fun isLocal(url: String) = Regex("^http://localhost[:/]").containsMatchIn(url)
}

/** A Test under way or done, for one provider. */
data class OAuthTest(val waiting: Boolean = false, val text: String = "", val bad: Boolean = false)

data class SignInState(
    /** Ready(null): the server has no sign-in settings to give (older). */
    val config: Load<AuthConfig?> = Load.Loading,
    val busy: String? = null,
    val note: Actions.Note? = null,
    /** A password was just set: the new authenticator secret, shown once. */
    val enrol: PasswordSet? = null,
    val tests: Map<String, OAuthTest> = emptyMap(),
)

class SignInEvents(
    val onToggle: (String, Boolean) -> Unit = { _, _ -> },
    /** The forms wait for these: each throws when it was refused. */
    val onSetPassword: suspend (String) -> Unit = {},
    val onSaveOAuth: suspend (provider: String, clientId: String, secret: String, allowed: String) -> Unit = { _, _, _, _ -> },
    val onTest: (String) -> Unit = {},
    val onCancelTest: (String) -> Unit = {},
    val onRemove: (String) -> Unit = {},
    val onCopy: (String) -> Unit = {},
    val onOpen: (String) -> Unit = {},
    /** Hand the new secret to an authenticator app on this phone (otpauth://). */
    val onAuthenticator: (String) -> Unit = {},
    val onConfiguration: () -> Unit = {},
    /** The bot token ("" keeps the saved one) and the allowed Telegram username. */
    val onSaveTelegram: suspend (String, String) -> Unit = { _, _ -> },
    val onClearTelegram: () -> Unit = {},
    val onRestart: () -> Unit = {},
    /** The new secret is in the person's authenticator: it goes from the page. */
    val onEnrolled: () -> Unit = {},
    val onRetry: () -> Unit = {},
    val onCloseNote: () -> Unit = {},
    val onBack: () -> Unit = {},
)

@Composable
fun SignInRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val open = rememberSettingsOpen()
    val host = LocalHost.current
    val ctx = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val actions = rememberActions()
    val scope = rememberCoroutineScope()
    val config = rememberLoad(what = "the sign-in settings") { api.auth.config() }
    var enrol by remember { mutableStateOf<PasswordSet?>(null) }
    val tests = remember { mutableStateMapOf<String, OAuthTest>() }
    val jobs = remember { HashMap<String, Job>() }
    val label = { m: String -> mapOf("telegram" to "Telegram", "password" to "Password and code", "google" to "Google", "github" to "GitHub")[m] ?: m }

    SignInScreen(
        SignInState(config.value, actions.busy, actions.note, enrol, tests.toMap()),
        SignInEvents(
            onToggle = { m, on -> actions.run("toggle-$m", "${label(m)} sign-in ${if (on) "on" else "off"}", config::reload) { api.auth.setEnabled(m, on) } },
            onSetPassword = { pw -> enrol = api.auth.setPassword(pw); config.reload() },
            onSaveOAuth = { p, id, secret, allowed -> api.auth.saveOAuth(p, id, secret, allowed); actions.note = Actions.Note("Saved. Test it to turn it on.", false); config.reload() },
            onTest = { p ->
                jobs[p]?.cancel()
                jobs[p] = scope.launch {
                    tests[p] = OAuthTest(waiting = true, text = "Starting the test")
                    val start = try { api.auth.startTest(p) } catch (e: ApiException) { tests[p] = OAuthTest(text = errorText(e), bad = true); return@launch }
                    host.openExternal(start.url)
                    tests[p] = OAuthTest(waiting = true, text = "Waiting for the sign-in in the browser")
                    val until = System.currentTimeMillis() + 10 * 60_000
                    while (System.currentTimeMillis() < until) {
                        delay(1500)
                        val r = try { api.auth.poll(start.pollId) } catch (_: ApiException) { continue }
                        when (r.status) {
                            "done" -> {
                                tests.remove(p)
                                actions.note = Actions.Note("${label(p)} sign-in works" + (if (r.account.isNotEmpty()) " (${r.account})" else ""), false)
                                config.reload(); return@launch
                            }
                            "failed" -> { tests[p] = OAuthTest(text = r.error.ifEmpty { "The test did not pass" } + (if (r.account.isNotEmpty()) " (signed in as ${r.account})" else ""), bad = true); return@launch }
                            "expired" -> { tests[p] = OAuthTest(text = "The test ran out of time", bad = true); return@launch }
                        }
                    }
                    tests[p] = OAuthTest(text = "The test ran out of time", bad = true)
                }
            },
            onCancelTest = { p -> jobs.remove(p)?.cancel(); tests.remove(p) },
            onRemove = { p -> actions.run("remove-$p", "Removed", config::reload) { api.auth.clearOAuth(p) } },
            onCopy = { t -> clipboard.setText(AnnotatedString(t)); actions.note = Actions.Note("Copied", false) },
            onOpen = { host.openExternal(it) },
            onAuthenticator = { uri ->
                val ok = runCatching { ctx.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(uri)).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess
                if (!ok) actions.note = Actions.Note("No authenticator app on this phone opens it. Type the code in by hand.", true)
            },
            onConfiguration = { open(SettingsPage.Config) },
            onSaveTelegram = { token, user ->
                val r = api.auth.saveTelegram(token, user)
                actions.note = Actions.Note(if (r.restartRequired) "Saved. The bot starts after a restart." else "Saved", false)
                config.reload()
            },
            onClearTelegram = { actions.run("tg-clear", "Telegram bot removed. Restart Crundi to stop it.", config::reload) { api.auth.clearTelegram() } },
            onRestart = { actions.run("restart", "Restarting…") { api.system.restart() } },
            onEnrolled = { enrol = null },
            onRetry = config::reload,
            onCloseNote = actions::clear,
            onBack = { nav.back() },
        ),
    )
}

/** [form]: a form open at first ("password", "telegram", "google", "github"), for pictures. */
@Composable
fun SignInScreen(state: SignInState, events: SignInEvents = SignInEvents(), form: String? = null) {
    var ask by remember { mutableStateOf<SettingsQuestion?>(null) }
    var open by remember { mutableStateOf(form) }
    val config = state.config.valueOrNull
    SettingsPageFrame(SettingsPage.SignIn, state.note, events.onCloseNote, events.onBack) {
        SettingsLoaded(state.config, "the sign-in settings", events.onRetry, "key") { c ->
            if (c == null) DsEmpty("This server does not support changing how you sign in from here", icon = "key", body = "Update the server to use it.")
            else SettingsColumn {
                val testing = state.tests.values.any { it.waiting }
                if (state.enrol?.totpSecret.isNullOrEmpty()) SettingsUnsaved(testing, "A sign-in test is still waiting. Leaving stops it.") else SettingsUnsaved(true, "The new code for your authenticator is not shown again.")
                state.enrol?.takeIf { it.totpSecret.isNotEmpty() }?.let { Enrol(it, events) }
                SettingsPart(note = "Any one of these is enough, and one always stays on.") {
                    SettingsCard {
                        Method(c, "password", "Password and code", if (c.passwordSet) "A password and the 6-digit code of your authenticator" else "Not set up", state, events,
                            first = (if (c.passwordSet) "Change" else "Set up") to { open = "password" })
                        val tb = c.telegramBot
                        if (tb == null) Method(c, "telegram", "Telegram", if (c.telegramAvailable) null else "Not set up", state, events, first = if (c.telegramAvailable) null else "Set up" to events.onConfiguration)
                        else Method(
                            c, "telegram", "Telegram", SignInRules.telegramStatus(tb), state, events,
                            first = when {
                                tb.restartRequired -> "Restart" to { ask = restartQuestion(events.onRestart) }
                                !tb.tokenSet -> "Set up" to { open = "telegram" }
                                else -> null
                            },
                            more = if (!tb.tokenSet) emptyList() else dsActs(
                                listOf(DsActItem("Edit", "pencil") { open = "telegram" }),
                                listOf(DsActItem("Remove", "trash", danger = true) {
                                    ask = question("Remove Telegram sign-in?", "Telegram sign-in and Telegram notifications both stop after the next restart.", "Remove", danger = true, icon = "trash", onYes = events.onClearTelegram)
                                }),
                            ),
                        )
                        c.oauth?.let { all ->
                            for (p in OAUTH_PROVIDERS) {
                                val o = all.of(p.key)
                                val test = state.tests[p.key]
                                val url = c.callbackUrls[p.key].orEmpty()
                                Method(
                                    c, p.key, p.label, if (test?.waiting == true) test.text else SignInRules.oauthStatus(o), state, events, error = test?.takeIf { it.bad }?.text,
                                    first = when {
                                        test?.waiting == true -> "Stop waiting" to { events.onCancelTest(p.key) }
                                        !o.configured -> "Set up" to { open = p.key }
                                        !o.verified -> "Test" to { events.onTest(p.key) }
                                        else -> null
                                    },
                                    more = if (test?.waiting == true || !o.configured) emptyList() else dsActs(
                                        listOfNotNull(
                                            DsActItem("Test", "check") { events.onTest(p.key) },
                                            DsActItem("Edit", "pencil") { open = p.key },
                                            if (url.isEmpty()) null else DsActItem("Copy the redirect address", "copy") { events.onCopy(url) },
                                        ),
                                        listOf(DsActItem("Remove", "trash", danger = true) {
                                            ask = question("Remove ${p.label} sign-in?", "Its client ID and secret are forgotten.", "Remove", danger = true, icon = "trash") { events.onRemove(p.key) }
                                        }),
                                    ),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
    SettingsAsk(ask) { ask = null }
    if (config != null) when (val f = open) {
        null -> Unit
        "password" -> PasswordForm(config.passwordSet, events.onSetPassword) { open = null }
        "telegram" -> config.telegramBot?.let { TelegramForm(it, events.onSaveTelegram, events.onOpen) { open = null } }
        else -> OAUTH_PROVIDERS.firstOrNull { it.key == f }?.let { p ->
            OAuthForm(p, config.oauth?.of(f) ?: OAuthView(), config.callbackUrls[f].orEmpty(), { id, secret, allowed -> events.onSaveOAuth(f, id, secret, allowed) }, events.onOpen) { open = null }
        }
    }
}

/** A way to sign in: where it stands, the next thing to do, the rest under "…", and its switch. */
@Composable
private fun Method(
    c: AuthConfig, method: String, label: String, desc: String?, state: SignInState, events: SignInEvents, error: String? = null,
    first: Pair<String, () -> Unit>? = null, more: List<mv.obitech.crundi.ui.ds.DsAct> = emptyList(),
) = DsSettingRow(label, desc = desc, error = error, controlW = DsPageDimens.SetControlW) {
    var menu by remember { mutableStateOf(false) }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        if (first != null) DsButton(first.first, first.second, small = true)
        if (more.isNotEmpty()) Box {
            DsIconButton("more", "More for $label", { menu = true }, row = true, open = menu)
            DsActionMenu(menu, { menu = false }, more, title = label, alignEnd = true)
        }
        DsSwitch(c.isOn(method), { events.onToggle(method, it) }, label, enabled = SignInRules.canSwitch(c, method) && state.busy != "toggle-$method")
    }
}

/** The new authenticator secret: shown once, and it stays until the person has it. */
@Composable
private fun Enrol(e: PasswordSet, events: SignInEvents) = Stack {
    DsAlertLine(DsAlertTone.Warn, "Add this code to your authenticator app now. It is shown once, and you cannot sign in with the new password without it.")
    SettingsCard { DsKeyValue("Code", e.totpSecret, copy = true) }
    SettingsButtons {
        if (e.uri.startsWith("otpauth://")) DsButton("Open the authenticator", { events.onAuthenticator(e.uri) }, icon = "external-link")
        DsButton("I have it", events.onEnrolled)
    }
}

@Composable
private fun PasswordForm(set: Boolean, onSave: suspend (String) -> Unit, onCancel: () -> Unit) {
    val send = rememberFormSend()
    var pw by remember { mutableStateOf("") }
    var short by remember { mutableStateOf(false) }
    SettingsForm(if (set) "Change the password" else "Set a password", if (set) "Change" else "Set", { if (pw.length < SignInRules.PASSWORD_MIN) short = true else send.go(onCancel) { onSave(pw) } }, onCancel, send.busy, send.error, enabled = pw.isNotEmpty()) {
        SettingsField("New password", "At least 12 characters. It comes with a new code for your authenticator: the old one stops working.", error = if (short) "At least 12 characters" else null) {
            DsSecretField(pw, { pw = it; short = false }, Modifier.fillMaxWidth(), passphrase = true, eye = true)
        }
    }
}

@Composable
private fun TelegramForm(t: TelegramBot, onSave: suspend (String, String) -> Unit, onOpen: (String) -> Unit, onCancel: () -> Unit) {
    val send = rememberFormSend()
    var token by remember { mutableStateOf("") }
    var user by remember { mutableStateOf(t.allowedUsername) }
    SettingsForm(
        "Telegram", "Save", { send.go(onCancel) { onSave(token.trim(), user.trim()) } }, onCancel, send.busy, send.error, enabled = user.isNotBlank() && (t.tokenSet || token.isNotBlank()),
        intro = "In Telegram, message @BotFather, send /newbot, and copy the token it gives you. The same bot sends the Telegram notifications.",
    ) {
        SettingsLink("Open @BotFather", "https://t.me/BotFather", onOpen = onOpen)
        SettingsField("Bot token") { DsSecretField(token, { token = it }, Modifier.fillMaxWidth(), passphrase = true, eye = true, placeholder = if (t.tokenSet) KEEP else "123456:ABC-DEF...") }
        SettingsField("Your Telegram username") { DsSmallField(user, { user = it }, Modifier.fillMaxWidth(), placeholder = "your-username", height = dsFieldHeight(), keyboard = PlainKeys) }
    }
}

/** A secret that is saved: its field is empty, and stays so to keep it. */
internal const val KEEP = "Saved. Leave empty to keep it"

@Composable
private fun OAuthForm(p: OAuthProvider, o: OAuthView, url: String, onSave: suspend (String, String, String) -> Unit, onOpen: (String) -> Unit, onCancel: () -> Unit) {
    val send = rememberFormSend()
    var id by remember { mutableStateOf(o.clientId) }
    var secret by remember { mutableStateOf("") }
    var allowed by remember { mutableStateOf(o.allowed) }
    SettingsForm(p.label, "Save", { send.go(onCancel) { onSave(id.trim(), secret.trim(), allowed.trim()) } }, onCancel, send.busy, send.error, enabled = id.isNotBlank() && allowed.isNotBlank() && (o.secretSet || secret.isNotBlank()), intro = p.where,
        changes = DsLeave.of(send.busy, o.clientId to id, "" to secret, o.allowed to allowed)) {
        SettingsCard { DsKeyValue("Address", url.ifEmpty { "Unknown until this server has a public address" }, copy = url.isNotEmpty(), mono = url.isNotEmpty()) }
        if (SignInRules.isLocal(url)) SettingsWords("A local address: it works only when signing in on that computer.")
        SettingsLink(p.go, p.link, onOpen = onOpen)
        SettingsField("Client ID") { DsSmallField(id, { id = it }, Modifier.fillMaxWidth(), mono = true, height = dsFieldHeight(), keyboard = PlainKeys) }
        SettingsField("Client secret") { DsSecretField(secret, { secret = it }, Modifier.fillMaxWidth(), passphrase = true, eye = true, placeholder = if (o.secretSet) KEEP else "") }
        SettingsField(p.account) { DsSmallField(allowed, { allowed = it }, Modifier.fillMaxWidth(), placeholder = p.placeholder, height = dsFieldHeight(), keyboard = PlainKeys) }
    }
}
