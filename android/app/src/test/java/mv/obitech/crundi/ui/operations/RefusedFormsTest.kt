package mv.obitech.crundi.ui.operations

import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CompletableDeferred
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.AuthConfig
import mv.obitech.crundi.api.BackupItem
import mv.obitech.crundi.api.BackupStatus
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.FakeTransport
import mv.obitech.crundi.api.OAuthConfigs
import mv.obitech.crundi.api.OAuthView
import mv.obitech.crundi.api.PushStatus
import mv.obitech.crundi.api.TelegramBot
import mv.obitech.crundi.api.model.Collaborators
import mv.obitech.crundi.api.model.NotifyChannel
import mv.obitech.crundi.api.model.Service
import mv.obitech.crundi.api.model.TelegramChannel
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.StaticShellSource
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.voice.PinPageRoute
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** One form: what is typed in it (by the field's place), its button, and the screen it is opened on, whose save is refused. */
private class RefusedForm(
    val name: String,
    val typed: List<Pair<Int, String>>,
    val ok: String,
    /** The typed text is hidden until its eye is pressed. */
    val hidden: Boolean = false,
    val open: RefusedFormsTest.() -> Unit = {},
    val screen: @Composable (refuse: suspend () -> Unit) -> Unit,
)

/** Ruling 34 (F28): a form stays until the server has answered; refused, it keeps every word, says why, and can be sent again. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h1400dp")
class RefusedFormsTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()

    private val auth = AuthConfig(
        telegram = true, telegramAvailable = true, oauth = OAuthConfigs(google = OAuthView(clientId = "old", secretSet = true, allowed = "me@example.com")),
        telegramBot = TelegramBot(tokenSet = true, allowedUsername = "someone"),
    )
    private val people = CrundiJson.decodeFromString<Collaborators>("""{"collaborators":[{"id":"c1","name":"Sam","project":"atlas"}],"sandbox":{"ok":true}}""")
    private val info = InfoState(collab = Load.Ready(people))
    private val web = Service("atlas:web", "web", "atlas", "npm run dev", status = "running")

    internal fun menu(of: String, item: String) {
        rule.onNodeWithContentDescription(of).performScrollTo().performClick()
        rule.onNodeWithText(item).performClick()
        rule.waitForIdle()
    }

    private val forms = listOf(
        RefusedForm("Register", listOf(0 to "kite", 1 to "npm run kite", 4 to "4310"), "Register") { no ->
            ServicesScreen(ServicesState(Load.Ready(listOf(web)), project = "atlas"), ServicesEvents(onRegister = { no() }), registering = true)
        },
        RefusedForm("Port", listOf(0 to "4310"), "Save", open = { menu("What to do with web", "Port…") }) { no ->
            ServicesScreen(ServicesState(Load.Ready(listOf(web)), project = "atlas"), ServicesEvents(onSetPort = { _, _ -> no() }))
        },
        RefusedForm("Password", listOf(0 to "a long enough one"), "Set", hidden = true) { no ->
            SignInScreen(SignInState(Load.Ready(auth)), SignInEvents(onSetPassword = { no() }), form = "password")
        },
        RefusedForm("Google", listOf(0 to "1048572-kite", 2 to "kite@example.com"), "Save") { no ->
            SignInScreen(SignInState(Load.Ready(auth)), SignInEvents(onSaveOAuth = { _, _, _, _ -> no() }), form = "google")
        },
        RefusedForm("Telegram", listOf(1 to "kite_owner"), "Save") { no ->
            SignInScreen(SignInState(Load.Ready(auth)), SignInEvents(onSaveTelegram = { _, _ -> no() }), form = "telegram")
        },
        RefusedForm("Telegram chat", listOf(0 to "445566"), "Save", open = { rule.onNodeWithText("Telegram chat").performClick() }) { no ->
            NotificationsScreen(NotificationsState(Load.Ready(listOf(NotifyChannel("telegram", "Telegram", enabled = true, telegram = TelegramChannel(botStatus = "connected")))), Load.Ready(emptyMap())), onTelegramChat = { no() })
        },
        RefusedForm("Push key", listOf(0 to "pk-kite-1"), "Save", hidden = true) { no ->
            PhonePageScreen(PhonePageState(Load.Ready(PushStatus())), PhonePageEvents(onKey = { no() }), form = "key")
        },
        RefusedForm("Relay", listOf(0 to "https://kite.example"), "Use this relay") { no ->
            PhonePageScreen(PhonePageState(Load.Ready(PushStatus())), PhonePageEvents(onRelay = { no() }), form = "relay")
        },
        RefusedForm("Restore", listOf(-1 to "kite passphrase"), "Restore and restart", hidden = true) { no ->
            BackupScreen(BackupState(Load.Ready(BackupStatus(configured = true))), BackupEvents(onRestore = { _, _ -> no() }), restoring = BackupItem("a.crundi-backup", at = 1_700_000_000_000L))
        },
        RefusedForm("Extend", listOf(0 to "31"), "Extend", open = { menu("What to do with Sam in atlas", "Extend") }) { no ->
            InfoScreen(info, InfoEvents(onExtend = { _, _ -> no() }))
        },
        RefusedForm("Limit", listOf(0 to "3M"), "Save", open = { menu("What to do with Sam", "Set a limit") }) { no ->
            InfoScreen(info, InfoEvents(onSetLimit = { _, _ -> no() }))
        },
    )

    private fun fields() = rule.onAllNodes(hasSetTextAction())
    private fun has(word: String) = rule.onAllNodes(hasSetTextAction() and hasText(word)).fetchSemanticsNodes().isNotEmpty()
    private fun wait(text: String, of: String) = try {
        rule.waitUntil(5_000) { rule.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }
    } catch (e: Throwable) { throw AssertionError("$of never said “$text”", e) }

    @Test fun aRefusedSaveKeepsTheFormAndItsWords() {
        var at by mutableStateOf(forms.first())
        var gate = CompletableDeferred<Unit>()
        var sent = 0
        rule.setContent { DsTheme { key(at.name) { at.screen { sent++; gate.await(); throw ApiException(409, "Not today") } } } }
        for (f in forms) {
            gate = CompletableDeferred(); sent = 0; at = f
            rule.waitForIdle()
            f.open(this)
            rule.waitForIdle()
            val n = fields().fetchSemanticsNodes().size
            for ((i, t) in f.typed) fields()[if (i < 0) n + i else i].performTextReplacement(t)
            if (f.hidden) rule.onAllNodesWithContentDescription("Show").onLast().performClick()
            fun words(state: String) { for ((_, t) in f.typed) assertTrue("${f.name}, $state: “$t” is gone", has(t)) }
            fun send() { rule.onAllNodesWithText(f.ok).onLast().performClick(); rule.waitForIdle() }
            words("typed")
            send(); send()
            assertEquals("${f.name}: sent once while it waits", 1, sent)
            words("waiting")
            gate.complete(Unit)
            wait("Not today", f.name)
            words("refused")
            // Said, and it can be tried again with the same words.
            send()
            assertEquals("${f.name}: sent again", 2, sent)
        }
    }

    private fun route(http: FakeTransport, content: @Composable () -> Unit) {
        val app = object : AppServices {
            override val shell = StaticShellSource(ShellData())
            override val api = CrundiClient(http)
        }
        rule.setContent { CompositionLocalProvider(LocalAppServices provides app) { DsTheme { content() } } }
    }

    /** The backup's settings are the page itself: refused, it says why over them and they stay as typed. */
    @Test fun refusedBackupSettingsStayAsTyped() {
        val http = FakeTransport().on("GET /api/backup", """{"ok":true,"storage":{"endpoint":"https://old.example","bucket":"old"}}""").on("POST /api/backup/settings", """{"ok":false,"error":"Not today"}""", 409)
        route(http) { BackupRoute() }
        wait("Endpoint", "Backup")
        fields()[0].performTextReplacement("https://kite.example"); fields()[1].performTextReplacement("kites")
        rule.onNodeWithText("Save").performClick()
        wait("Not today", "Backup")
        assertTrue(has("https://kite.example")); assertTrue(has("kites"))
    }

    @Test fun aRefusedPinStaysInItsForm() {
        val http = FakeTransport().on("GET /api/voice/kid", """{"ok":true,"on":false,"pinSet":false}""").on("POST /api/voice/kid/pin", """{"ok":false,"error":"Not today"}""", 409)
        route(http) { PinPageRoute() }
        wait("Not set", "PIN")
        rule.onNodeWithText("Set").performClick()
        fields()[0].performTextReplacement("4821")
        rule.onNodeWithContentDescription("Show").performClick()
        rule.onAllNodesWithText("Set").onLast().performClick()
        wait("Not today", "PIN")
        assertTrue("the PIN typed is gone", has("4821"))
    }
}
