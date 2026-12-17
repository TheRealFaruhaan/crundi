package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatBypass
import mv.obitech.crundi.api.model.ChatContext
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.api.model.ChatScheduleItem
import mv.obitech.crundi.api.model.ChatTrigger
import mv.obitech.crundi.api.model.PendingInjection
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.chats.ChatVoiceUi
import mv.obitech.crundi.ui.chats.Composer
import mv.obitech.crundi.ui.chats.ComposerActions
import mv.obitech.crundi.ui.chats.ComposerInfo
import mv.obitech.crundi.ui.chats.ComposerMenu
import mv.obitech.crundi.ui.chats.ComposerMenuPanel
import mv.obitech.crundi.ui.chats.ComposerUi
import mv.obitech.crundi.ui.chats.Scheduled
import mv.obitech.crundi.ui.chats.UploadFailure
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.operations.ChatsGroup
import mv.obitech.crundi.ui.operations.SettingsChats
import mv.obitech.crundi.ui.operations.SettingsHome
import mv.obitech.crundi.ui.operations.SettingsScreen
import mv.obitech.crundi.ui.workbench.LaunchMode
import mv.obitech.crundi.ui.workbench.TerminalLauncher
import org.junit.Test
import org.robolectric.annotation.Config
import java.time.Instant

/**
 * Phase 3, part AC (docs/build/redesign-3.md 3.3 to 3.6, 3.11, 3.12): the
 * composer bar and what sits above it, its menus and sheets as they stand,
 * the launcher and Settings › Chats, on a phone and at tablet width.
 */
class ComposerScreens : ScreenshotTest() {
    private val noChat = object : ChatActions {}
    private val none = object : ComposerActions {}
    private val now = FixedClock.NOW

    // Claude Code 2.1.347's own list, as the server makes it (F25): the same rows as the web's pictures.
    private val models = RealFixtures.models
    private val allCaps = setOf(
        ChatsApi.Caps.LAUNCH_BYPASS, ChatsApi.Caps.DEFAULTS, ChatsApi.Caps.MODELS, ChatsApi.Caps.EFFORT,
        ChatsApi.Caps.ULTRACODE, ChatsApi.Caps.AUTOCOMPACT, ChatsApi.Caps.CONTEXT,
    )
    private val info = ComposerInfo(
        mode = "acceptEdits", bypass = ChatBypass(ok = false, why = "This chat was started without the bypass option. Start a new chat to use it"),
        caps = allCaps, defaults = ChatDefaults("acceptEdits", ""),
        model = "opus", modelId = "claude-opus-5-5", models = models, effort = "high", perTurnEffort = false,
        ultracode = false, ultracodeAvailable = true, autocompact = "",
        context = ChatContext(272_200, 1_000_000, 950_000),
    )

    private fun at(minutes: Long) = ChatScheduleItem("s$minutes", "crundi", "", ChatTrigger("time", Instant.ofEpochMilli(now + minutes * 60_000).toString()))
    private val scheduled = listOf(
        Scheduled(at(64).copy(text = "Run the full test suite again and tell me what failed"), "c1", "Android API client"),
        Scheduled(at(60 * 18).copy(text = "Check the overnight build"), "c1", "Android API client"),
        Scheduled(ChatScheduleItem("s3", "crundi", "Summarise what changed", ChatTrigger("turn-end")), "c1", "Android API client"),
        Scheduled(ChatScheduleItem("s4", "crundi", "Carry on with the refactor", ChatTrigger("limit-reset")), "c1", "Android API client"),
    )

    /** One composer at the bottom of the screen, as the chat draws it. */
    @Composable
    private fun AtBottom(content: @Composable () -> Unit) =
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) { Box(Modifier.widthIn(max = 760.dp).fillMaxWidth()) { content() } }

    /** Several composers one above the other, each with a line saying which. */
    @Composable
    private fun Stack(vararg rows: Pair<String, @Composable () -> Unit>) = DsTheme {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(vertical = DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            for ((label, row) in rows) {
                Text(label, style = DsType.Meta.copy(color = DsColors.T3), modifier = Modifier.padding(horizontal = DsDimens.S3))
                row()
            }
        }
    }

    // ─── The chat with its composer ──────────────────────────────────────

    @Test fun chat() = shot("chat3-composer-chat") {
        ChatScreen(ChatUi(FakeApi.chat(0), composer = ComposerUi(models = models)), noChat)
    }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun chatTablet() = shot("chat3-composer-chat-tablet") {
        ChatScreen(ChatUi(FakeApi.chat(0), composer = ComposerUi(models = models)), noChat)
    }

    // ─── The bar's states ────────────────────────────────────────────────

    @Composable
    private fun States() = Stack(
        "Idle, empty" to { Composer("", none, info = info) },
        "A draft, Enter makes a new line" to { Composer("Make the retry wait twice as long", none, info = info, enterSends = false) },
        "Working: Queue, and Stop" to { Composer("and the 401 renewal", none, info = info, busy = true, pending = listOf(PendingInjection("Also check the timeout", "u1", "sent"))) },
        "Stop pressed once" to { Composer("", none, info = info, busy = true, stopArmed = true) },
        "A long queued message: Shown trimmed" to {
            Composer("", none, info = info, busy = true, pending = listOf(PendingInjection((1..7).joinToString("\n") { "Step $it: check the renewal path and the retry after a 401" }, "u2", "queued")))
        },
        "Bypass checks, Fable with Ultracode" to { Composer("", none, info = info.copy(mode = "bypassPermissions", model = "fable", modelId = "claude-fable-5-2", ultracode = true)) },
        "Ended" to { Composer("", none, info = info, ended = true) },
    )

    @Test fun states() = shoot("chat3-composer-states") { States() }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun statesTablet() = shoot("chat3-composer-states-tablet") { States() }

    /** 1.3: the bar folds by its own width (the bubble's narrow column, a split pane). */
    @Test @Config(qualifiers = "+w1000dp-h1400dp")
    fun folds() = shoot("chat3-composer-folds") {
        Stack(*listOf(700, 590, 560, 500, 400, 360, 340, 316).map { w ->
            "$w dp" to @Composable { Box(Modifier.width(w.dp)) { Composer("", none, info = info) } }
        }.toTypedArray())
    }

    // ─── Above the box ───────────────────────────────────────────────────

    @Composable
    private fun Above() = Stack(
        "Scheduled for this chat, three rows and more" to { Composer("", none, info = info, scheduled = scheduled) },
        "An upload that failed (U1 to U3), Retry" to { Composer("", none, info = info, alert = "Could not upload Screenshot_2026-12-17.png: the server ran out of space", retry = true) },
        "Recording" to {
            Composer("", none, info = info, voice = ChatVoiceUi(mode = ChatVoiceUi.Mode.On, interim = "and make the retry wait twice as long", since = now - 7_000))
        },
        "Holding the mic, slid toward Cancel" to {
            Composer("", none, info = info, voice = ChatVoiceUi(mode = ChatVoiceUi.Mode.Holding, interim = "never mind", since = now - 3_000, cancelProgress = 0.9f))
        },
    )

    @Test fun above() = shoot("chat3-composer-above") { Above() }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun aboveTablet() = shoot("chat3-composer-above-tablet") { Above() }

    @Test fun uploadErrorInChat() = shoot("chat3-upload-error") {
        ChatScreen(ChatUi(FakeApi.chat(0), composer = ComposerUi(failed = UploadFailure("Screenshot_2026-12-17.png", "Could not upload Screenshot_2026-12-17.png: the server ran out of space", null))), noChat)
    }

    // ─── The menus (phone: a sheet; wider: a menu by its pill) ────────────

    @Composable
    private fun Menu(menu: ComposerMenu, phone: Boolean, i: ComposerInfo = info, busy: Boolean = false, draft: String = "Run the full test suite again", editing: Boolean = false) =
        DsTheme { AtBottom { Box(Modifier.padding(DsDimens.S2)) { ComposerMenuPanel(menu, i, phone, draft, busy, editing, now) } } }

    @Test fun modes() = shoot("chat3-modes") { Menu(ComposerMenu.Mode, phone = true) }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun modesTablet() = shoot("chat3-modes-tablet") { Menu(ComposerMenu.Mode, phone = false) }

    /** A collaborator on a server that lets Bypass start: Bypass can be chosen, "Use as default" is the owner's. */
    @Test fun modesCollaborator() = shoot("chat3-modes-collaborator") {
        Menu(ComposerMenu.Mode, phone = true, i = info.copy(owner = false, bypass = ChatBypass(ok = true)))
    }

    @Test fun model() = shoot("chat3-model") { Menu(ComposerMenu.Model, phone = true) }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun modelTablet() = shoot("chat3-model-tablet") { Menu(ComposerMenu.Model, phone = false) }

    /** While working, as the web's: each row "From the next turn", Effort keeping its value, Ultracode in the tick column. */
    @Test fun modelWorking() = shoot("chat3-model-working") {
        Menu(ComposerMenu.Model, phone = true, busy = true, i = info.copy(perTurnEffort = true))
    }

    /** Haiku while working: no effort chosen, Ultracode not available on it. */
    @Test fun modelWorkingHaiku() = shoot("chat3-model-working-haiku") {
        Menu(ComposerMenu.Model, phone = true, busy = true, i = info.copy(model = "haiku", modelId = "claude-haiku-5-5", effort = "", ultracodeAvailable = false, perTurnEffort = true))
    }

    /** An older server: no model list, so today's three, and no Effort, Ultracode or Auto-compact rows. */
    @Test fun modelOldServer() = shoot("chat3-model-old-server") {
        Menu(ComposerMenu.Model, phone = true, i = ComposerInfo(model = "sonnet"))
    }

    @Test fun effort() = shoot("chat3-effort") { Menu(ComposerMenu.Effort, phone = true) }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun effortTablet() = shoot("chat3-effort-tablet") { Menu(ComposerMenu.Effort, phone = false) }

    @Test fun autocompact() = shoot("chat3-autocompact") { Menu(ComposerMenu.Autocompact, phone = true, i = info.copy(autocompact = "400000")) }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun autocompactTablet() = shoot("chat3-autocompact-tablet") { Menu(ComposerMenu.Autocompact, phone = false, i = info.copy(autocompact = "400000")) }

    @Test fun sendLater() = shoot("chat3-sendlater") { Menu(ComposerMenu.SendLater, phone = true, i = info.copy(limitWarmup = false)) }

    /** Editing a scheduled message: Send later says it replaces it. */
    @Test fun sendLaterEditing() = shoot("chat3-sendlater-editing") { Menu(ComposerMenu.SendLater, phone = true, editing = true) }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun sendLaterTablet() = shoot("chat3-sendlater-tablet") { Menu(ComposerMenu.SendLater, phone = false, editing = true) }

    // ─── The launcher (P19) and Settings › Chats (O5) ─────────────────────

    @Test fun launcher() = shoot("chat3-launcher") {
        TerminalLauncher(onPick = {}, last = LaunchMode.Chat, startsIn = "acceptEdits")
    }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun launcherTablet() = shoot("chat3-launcher-tablet") {
        TerminalLauncher(onPick = {}, last = LaunchMode.Terminal, startsIn = "")
    }

    /** The group alone (it is the last of the page, below a phone's fold), then as an older server shows it. */
    @Test fun settingsChats() = shoot("chat3-settings-chats") {
        Column {
            ChatsGroup(SettingsChats(supported = true, defaults = ChatDefaults("acceptEdits", "400000")), {}, {})
            ChatsGroup(SettingsChats(supported = true, owner = false, defaults = ChatDefaults()), {}, {})
            ChatsGroup(SettingsChats(supported = false), {}, {})
        }
    }

    /** Loading (no claim yet), then a load that failed: "Could not load it" with Retry. */
    @Test fun settingsChatsLoading() = shoot("chat3-settings-chats-loading") {
        Column {
            ChatsGroup(SettingsChats(supported = true), {}, {})
            ChatsGroup(SettingsChats(supported = true, failed = true), {}, {})
            ChatsGroup(SettingsChats(supported = true, missing = true), {}, {})
        }
    }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun settingsChatsTablet() = shoot("chat3-settings-chats-tablet") {
        SettingsScreen(SettingsHome(host = "dev.example.com", chats = SettingsChats(supported = true, defaults = ChatDefaults("", "auto"))))
    }

    /** A picture with the chat fixture's show_image drawn from a real picture (F25). */
    private fun shot(name: String, host: mv.obitech.crundi.ui.shell.Host = mv.obitech.crundi.ui.shell.Host.None, content: @androidx.compose.runtime.Composable () -> Unit) =
        shoot(name, RealFixtures.chatServices(), host, content)
}
