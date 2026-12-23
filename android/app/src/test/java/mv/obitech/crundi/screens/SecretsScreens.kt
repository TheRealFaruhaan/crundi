package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import java.time.Instant
import mv.obitech.crundi.api.model.Secret
import mv.obitech.crundi.api.model.SecretRequest
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatSecretsActions
import mv.obitech.crundi.ui.chats.ChatSecretsCard
import mv.obitech.crundi.ui.chats.ChatSecretsForm
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.chats.LocalUnderChatHead
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.operations.AddForm
import mv.obitech.crundi.ui.operations.AddSecretForm
import mv.obitech.crundi.ui.operations.EditForm
import mv.obitech.crundi.ui.operations.EditSecretForm
import mv.obitech.crundi.ui.operations.LockAsk
import mv.obitech.crundi.ui.operations.LockAskForm
import mv.obitech.crundi.ui.operations.SecretPromptDock
import mv.obitech.crundi.ui.operations.SecretPromptState
import mv.obitech.crundi.ui.operations.SecretPromptStrip
import mv.obitech.crundi.ui.operations.SecretPromptUi
import mv.obitech.crundi.ui.operations.SecretsScreen
import mv.obitech.crundi.ui.operations.SecretsState
import mv.obitech.crundi.ui.operations.UpgradeForm
import mv.obitech.crundi.ui.operations.UpgradeLockForm
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Test

/**
 * The Secrets tab, its questions and forms, and what waits over the other screens and in a bubble, at 390 and 1280
 * (build spec 7c, 3.11; the web's pictures are shared/secrets).
 */
class SecretsScreens : ScreenshotTest() {
    private val now = FixedClock.NOW
    private val day = 24 * 3_600_000L
    private fun ago(days: Int) = Instant.ofEpochMilli(now - days * day).toString()

    private val list = listOf(
        Secret("s1", "STRIPE_KEY", "Test mode, for the shop", ago(2), lock = "passphrase"),
        Secret("s2", "DEPLOY_TOKEN", "", ago(1), lock = "pin", needsUpgrade = true),
    ) + (0..7).map { Secret("c$it", "SERVICE_ACCOUNT_CREDENTIALS_FOR_THE_STAGING_CLUSTER_$it", "The staging cluster, region $it, read only", ago(40 + it), lock = "passphrase", needsUpgrade = it == 1) }

    private val run = SecretRequest("r1", "s2", "DEPLOY_TOKEN", "harbour", "To publish the release", kind = "run", command = "curl -sS -H \"Authorization: Bearer \$TOKEN\" https://harbour.example.com/api/releases \\\n  -d @release.json", envName = "TOKEN", sessionId = "a1b2c3d4e5f60718", lock = "pin")
    private val read = SecretRequest("r2", "s1", "STRIPE_KEY", "harbour", "", kind = "get", lock = "passphrase")
    private fun asks(vararg r: SecretRequest, state: SecretPromptState = SecretPromptState(), saved: Boolean = false, canSave: Boolean = false) =
        SecretPromptUi(r.toList(), state, who = { if (it.sessionId.isNotEmpty()) "Release notes, Harbour" else "Harbour" }, canAllow = { it.kind == "run" && it.sessionId.isNotEmpty() }, savedPin = { saved }, canSave = { canSave })

    private fun both(name: String, content: @Composable () -> Unit) {
        onPhone(); shoot("secrets-$name-390") { content() }
        onWide(); shoot("secrets-$name-1280") { content() }
    }

    /** [form] over the tab: a sheet on the phone, a dialog's panel on a wide window (its own window is not in a picture). */
    private fun over(name: String, form: @Composable (still: Boolean) -> Unit) = both(name) {
        Box(Modifier.fillMaxSize()) {
            SecretsScreen(SecretsState(list), now = now)
            DsTheme {
                if (dsPhone()) form(false)
                else Box(Modifier.fillMaxSize().background(DsColors.Scrim).padding(DsDimens.S4), contentAlignment = Alignment.Center) { form(true) }
            }
        }
    }

    // ─── The tab ───

    @Test fun waiting() = both("list") { SecretsScreen(SecretsState(list), asks(run, read), now = now) }

    @Test fun shown() = both("shown") { SecretsScreen(SecretsState(list, shown = mapOf("s1" to "sk_test_line_one\nline two of s1")), asks(read), now = now) }

    @Test fun empty() = both("empty") { SecretsScreen(SecretsState(emptyList()), now = now) }

    @Test fun failed() = both("failed") { SecretsScreen(SecretsState(list.take(2), error = "The server cannot be reached."), now = now) }

    // ─── Its questions and forms ───

    private fun ask(i: Int, form: LockAskForm, saved: Boolean = false, canSave: Boolean = false): @Composable (Boolean) -> Unit =
        { LockAskForm(LockAsk(list[i], "Show the value", "Show"), form, {}, {}, {}, saved = saved, canSave = canSave, still = it) }

    @Test fun askPin() = over("pin", ask(1, LockAskForm(typed = "4829"), canSave = true))
    @Test fun askPassphraseWrong() = over("passphrase-wrong", ask(0, LockAskForm(error = "Incorrect passphrase")))
    @Test fun askFingerprint() = over("pin-saved", ask(1, LockAskForm(), saved = true))

    @Test fun add() = over("add") { AddSecretForm(AddForm("STRIPE_KEY", "sk_test_1\nline two", "Test mode", "12345678", ""), {}, {}, {}, passphrase = true, still = it) }
    @Test fun addOlderServer() = over("add-older") { AddSecretForm(AddForm(), {}, {}, {}, passphrase = false, still = it) }

    @Test fun edit() = over("edit") { EditSecretForm(list[1], EditForm.of(list[1]), {}, {}, {}, still = it) }
    @Test fun editLock() = over("edit-lock") { EditSecretForm(list[1], EditForm.of(list[1]).copy(relock = true, a = "deploy-key-2026", b = "deploy-key-202", current = "135790"), {}, {}, {}, canSave = true, still = it) }

    @Test fun upgrade() = over("upgrade") { UpgradeLockForm("DEPLOY_TOKEN", "pin", UpgradeForm(a = "deploy-key-2026", b = "deploy-key-2026"), {}, {}, {}, canSave = true, still = it) }

    // ─── Over the other screens, and in a bubble ───

    private val noChat = object : ChatActions {}
    private val pane = FakeApi.state.chats("crundi").first()

    @Test fun dock() = both("dock") {
        Box(Modifier.fillMaxSize()) {
            ChatScreen(ChatUi(FakeApi.chat(0), pane = pane), noChat)
            SecretPromptDock(asks(run, read, state = SecretPromptState(allow = true, error = "Incorrect PIN"), canSave = true), overNav = dsPhone())
        }
    }

    @Test fun bubble() {
        onPhone()
        shoot("secrets-bubble-390", host = object : Host { override val isBubble = true }) {
            CompositionLocalProvider(LocalUnderChatHead provides { SecretPromptStrip(asks(run)) }) { ChatScreen(ChatUi(FakeApi.chat(0), pane = pane, isBubble = true), noChat) }
        }
    }

    @Test fun forThisChat() = both("chat-popover") {
        Box(Modifier.fillMaxSize()) {
            ChatScreen(ChatUi(FakeApi.chat(0), pane = pane, secretsOk = true), noChat)
            Box(Modifier.fillMaxSize().padding(DsDimens.S4), contentAlignment = Alignment.Center) {
                ChatSecretsCard(ChatSecretsForm(secrets = list.take(3), chosen = listOf("s1", "s2"), pins = mapOf("s1" to "correct horse"), adding = true), now, ChatSecretsActions(), savedPin = { it == "s2" })
            }
        }
    }
}
