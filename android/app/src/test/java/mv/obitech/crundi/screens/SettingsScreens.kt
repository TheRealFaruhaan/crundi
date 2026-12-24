package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import mv.obitech.crundi.api.AuthConfig
import mv.obitech.crundi.api.AwayClass
import mv.obitech.crundi.api.BackupItem
import mv.obitech.crundi.api.BackupLast
import mv.obitech.crundi.api.BackupSchedule
import mv.obitech.crundi.api.BackupStatus
import mv.obitech.crundi.api.BackupStorage
import mv.obitech.crundi.api.BrainStat
import mv.obitech.crundi.api.BrainStats
import mv.obitech.crundi.api.DeepgramVoice
import mv.obitech.crundi.api.KidApi
import mv.obitech.crundi.api.KidArea
import mv.obitech.crundi.api.KidGame
import mv.obitech.crundi.api.KidGames
import mv.obitech.crundi.api.KidGamesSettings
import mv.obitech.crundi.api.KidPoint
import mv.obitech.crundi.api.KidProgress
import mv.obitech.crundi.api.KidStatus
import mv.obitech.crundi.api.MemoryFile
import mv.obitech.crundi.api.OAuthConfigs
import mv.obitech.crundi.api.OAuthView
import mv.obitech.crundi.api.PairCode
import mv.obitech.crundi.api.PcAutoLock
import mv.obitech.crundi.api.PcLock
import mv.obitech.crundi.api.PushContact
import mv.obitech.crundi.api.PushDevice
import mv.obitech.crundi.api.PushStatus
import mv.obitech.crundi.api.SpeakerStatus
import mv.obitech.crundi.api.TelegramBot
import mv.obitech.crundi.api.VoiceAway
import mv.obitech.crundi.api.VoiceMemory
import mv.obitech.crundi.api.VoiceModel
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.VoiceSpend
import mv.obitech.crundi.api.VoiceWakeups
import mv.obitech.crundi.api.WakeItem
import mv.obitech.crundi.api.model.ChatDefaults
import mv.obitech.crundi.api.model.ClaudeAutocompact
import mv.obitech.crundi.api.model.ClaudeAutocompactModel
import mv.obitech.crundi.api.model.ClaudeUpdate
import mv.obitech.crundi.api.model.LoginSession
import mv.obitech.crundi.api.model.NotifyChannel
import mv.obitech.crundi.api.model.ServerSettings
import mv.obitech.crundi.api.model.SkillDetail
import mv.obitech.crundi.api.model.SkillList
import mv.obitech.crundi.api.model.TelegramChannel
import mv.obitech.crundi.api.model.UpdateStatus
import mv.obitech.crundi.ui.operations.Actions
import mv.obitech.crundi.ui.operations.BackupDueCard
import mv.obitech.crundi.ui.operations.BackupScreen
import mv.obitech.crundi.ui.operations.BackupState
import mv.obitech.crundi.ui.operations.ChatsScreen
import mv.obitech.crundi.ui.operations.ConfigScreen
import mv.obitech.crundi.ui.operations.ConfigState
import mv.obitech.crundi.ui.operations.GeneralScreen
import mv.obitech.crundi.ui.operations.GeneralState
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.NotificationsScreen
import mv.obitech.crundi.ui.operations.NotificationsState
import mv.obitech.crundi.ui.operations.PairShow
import mv.obitech.crundi.ui.operations.ConnectPhoneBody
import mv.obitech.crundi.ui.operations.PhonePageScreen
import mv.obitech.crundi.ui.operations.PhonePageState
import mv.obitech.crundi.ui.operations.PromptScreen
import mv.obitech.crundi.ui.operations.PromptState
import mv.obitech.crundi.ui.operations.ServerPageScreen
import mv.obitech.crundi.ui.operations.ServerPageState
import mv.obitech.crundi.ui.operations.SessionsScreen
import mv.obitech.crundi.ui.operations.SessionsState
import mv.obitech.crundi.ui.operations.SettingsChats
import mv.obitech.crundi.ui.operations.SettingsKnow
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.operations.SettingsScreen
import mv.obitech.crundi.ui.operations.SignInScreen
import mv.obitech.crundi.ui.operations.SignInState
import mv.obitech.crundi.ui.operations.SkillRef
import mv.obitech.crundi.ui.operations.SkillsScreen
import mv.obitech.crundi.ui.operations.SkillsUi
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.voice.CruSettingsScreen
import mv.obitech.crundi.voice.CruSettingsUi
import mv.obitech.crundi.voice.KidCard
import mv.obitech.crundi.voice.KidPageScreen
import mv.obitech.crundi.voice.KidPageState
import mv.obitech.crundi.voice.MemoryUi
import mv.obitech.crundi.voice.PinPageScreen
import mv.obitech.crundi.voice.PinPageState
import mv.obitech.crundi.voice.SpeakerUi
import mv.obitech.crundi.voice.WakeupsUi
import org.junit.Test

/** Settings (build spec 7c, section 2): the list and every page of it, at 390 dp and beside the list at 1280 dp. */
class SettingsScreens : ScreenshotTest() {
    private val now = FixedClock.NOW
    private val hour = 3_600_000L
    private val day = 24 * hour
    private val settings: ServerSettings = FakeApi.model("settings")
    private val know = SettingsKnow(
        setOf(KidApi.KID, KidApi.LOCK), update = FakeApi.model<UpdateStatus>("update"), kid = KidStatus(on = true, since = now - hour), whatsNew = true,
    )

    /** [page] alone on a phone of 390 ([tall]: high enough for all of it), and beside the list at 1280. */
    private fun both(name: String, page: SettingsPage, tall: Int = 844, wideTall: Int = 800, content: @Composable () -> Unit) {
        onPhone(tall)
        shoot("settings-$name-390") { DsTheme { content() } }
        onWide(wideTall)
        shoot("settings-$name-1280") { SettingsScreen(know, page) { if (it == page) content() } }
    }

    // ─── The list ───

    @Test fun list() {
        onPhone()
        shoot("settings-list-390") { SettingsScreen(know) }
        // All of it: Access has the PIN and PC lock.
        onPhone(1280)
        shoot("settings-list-whole-390") { SettingsScreen(know) }
    }

    // ─── Server ───

    private val claude = ClaudeUpdate("2.1.40", "2.1.45", "2.1.42", available = true, beyondTested = true, canUpdate = true, needsSudo = true)

    @Test fun server() = both("server", SettingsPage.Server) {
        ServerPageScreen(ServerPageState(Load.Ready(FakeApi.model<UpdateStatus>("update")), Load.Ready(claude), now = now))
    }

    @Test fun serverFailed() = both("server-failed", SettingsPage.Server) { ServerPageScreen(ServerPageState(Load.Failed("The server cannot be reached."), Load.Failed("The server cannot be reached."), now = now)) }

    @Test fun config() = both("config", SettingsPage.Config) { ConfigScreen(ConfigState(Load.Ready(settings), restartRequired = true, telegramElsewhere = true)) }

    private val status = BackupStatus(
        storage = BackupStorage("https://3f2a.r2.cloudflarestorage.com", "auto", "crundi-backups", "crundi/", "a1b2c3d4", hasSecret = true),
        hasPassphrase = true, schedule = BackupSchedule(true, "daily", "03:00"), keep = 14, configured = true,
        last = BackupLast(true, now - 9 * hour, "scheduled", "crundi/x.crundi-backup", 48_300_000, 2312),
        nextAt = now + 15 * hour, timezone = "Indian/Maldives", restartMode = "systemd",
    )
    private val items = listOf(
        BackupItem("crundi/crundi-dev-20261106-0300-scheduled.crundi-backup", 48_300_000, now - 9 * hour, "scheduled", "dev"),
        BackupItem("crundi/crundi-dev-20261105-1412-manual.crundi-backup", 47_900_000, now - 30 * hour, "manual", "dev"),
    )

    @Test fun backup() = both("backup", SettingsPage.Backup, tall = 1500, wideTall = 1300) {
        BackupScreen(BackupState(Load.Ready(status), items = items, testResult = "Connected. The bucket can be listed." to true, now = now))
    }

    @Test fun backupRestore() = both("backup-restore", SettingsPage.Backup) { BackupScreen(BackupState(Load.Ready(status), items = items, now = now), restoring = items[0]) }

    @Test fun backupOlderServer() = both("backup-older-server", SettingsPage.Backup) { BackupScreen(BackupState(Load.Ready(null), now = now)) }

    // ─── Claude ───

    private val autocompact = ClaudeAutocompact(
        listOf(
            ClaudeAutocompactModel("fable", "claude-fable-5-2", "Fable 5.2", 1_000_000),
            ClaudeAutocompactModel("opus", "claude-opus-5-5", "Opus 5.5", 1_000_000, "400000", "model"),
            ClaudeAutocompactModel("sonnet", "claude-sonnet-5-5", "Sonnet 5.5", 1_000_000, "300000", "all"),
        ),
        sizes = listOf(200_000L, 300_000L, 400_000L, 600_000L, 800_000L, 1_000_000L),
    )

    @Test fun chats() = both("chats", SettingsPage.Chats) { ChatsScreen(SettingsChats(supported = true, defaults = ChatDefaults("acceptEdits", ""), claudeSupported = true, claude = autocompact)) }

    @Test fun chatsFailed() = both("chats-failed", SettingsPage.Chats) { ChatsScreen(SettingsChats(supported = true, failed = true, claudeSupported = true, claudeLoad = "failed")) }

    @Test fun prompt() = both("prompt", SettingsPage.Prompt) {
        PromptScreen(PromptState(Load.Ready(settings), "crundi", Load.Ready("This repo deploys on merge to main. Work on dev; never push to main.")))
    }

    private val skills: SkillList = FakeApi.model("skills")

    @Test fun skills() = both("skills", SettingsPage.Skills, tall = 1100) { SkillsScreen(SkillsUi(Load.Ready(skills), showSynced = true)) }

    @Test fun skillsOpen() = both("skills-open", SettingsPage.Skills) {
        SkillsScreen(SkillsUi(Load.Ready(skills), open = SkillRef("global", "frontend-design"), detail = Load.Ready(FakeApi.model<SkillDetail>("skills-detail"))))
    }

    @Test fun general() = both("general", SettingsPage.General) { GeneralScreen(GeneralState(Load.Ready(settings), now = now)) }

    // ─── Cru ───

    private val voice = VoiceSettings(
        model = "claude-haiku-4-5", models = listOf(VoiceModel("claude-haiku-4-5", "Claude Haiku 4.5"), VoiceModel("claude-sonnet-4-5", "Claude Sonnet 4.5")),
        effort = "low", efforts = listOf("low", "medium", "high"),
        anthropicKeySet = true, deepgramKeySet = true, anthropicAdminKeySet = false, ttsVoice = "aura-2-draco-en",
        monthlyLimitUsd = 50.0, deepgramLimitUsd = 200.0, billingDay = 20, periodStart = "2026-11-20", nextReset = "2026-12-20",
        deepgramBillingDay = 1, deepgramNextReset = "2027-01-01", pauseMs = 2000, speechRate = 1.15, screenCloseSeconds = 60,
        brain = "claude-code", cliIdleMinutes = 30, spend = VoiceSpend(claudeUsd = 3.21, deepgramUsd = 1.04, turns = 142),
        adminCapable = false, away = VoiceAway(true, listOf("kanban", "notes")),
        awayClasses = listOf(AwayClass("chats", "Work in chats"), AwayClass("kanban", "Change the board"), AwayClass("notes", "Write notes"), AwayClass("services", "Start and stop services")),
        kidVoice = "", kidGames = KidGamesSettings(),
    )
    private val cru = CruSettingsUi(
        server = voice, now = now,
        deepgram = listOf(DeepgramVoice("aura-2-draco-en", "Draco", "British", "masculine"), DeepgramVoice("aura-2-pandora-en", "Pandora", "British", "feminine")),
        stats = BrainStats(true, "claude-code", listOf(
            BrainStat("api", "claude-haiku-4-5", turns = 118, failed = 1, medianMs = 2340.0, p90Ms = 4100.0, costPerTurnUsd = 0.0061, cacheReadShare = 0.82),
            BrainStat("claude-code", "claude-haiku-4-5", turns = 24, medianMs = 5120.0, p90Ms = 9800.0, costPerTurnUsd = 0.0143, cacheReadShare = 0.91),
        )),
        memory = MemoryUi(VoiceMemory(true, listOf(MemoryFile("user.md", "The owner likes short answers.", 31), MemoryFile("projects/crundi.md", "Work on dev.", 12)), entries = 214, meaning = "ready")),
        wakeups = WakeupsUi(VoiceWakeups(
            true,
            tickers = listOf(
                WakeItem("heartbeat", "ticker", "Heartbeat", "Look around now and then", enabled = true, lastFiredAt = now - hour, fires = 40, summary = "Every 30 minutes", builtin = true),
                WakeItem("t1", "ticker", "Morning report", "What happened overnight", enabled = false, createdBy = "owner", summary = "Every day at 08:00"),
            ),
            triggers = listOf(WakeItem("g1", "trigger", "Disk almost full", "Say so before it stops the server", enabled = true, createdBy = "cru", summary = "Disk above 90%")),
        )),
        speaker = SpeakerUi(SpeakerStatus(ok = true, available = true, enrolled = true, phrases = 8, seconds = 41.0, enrolledAt = "2026-11-06T10:00:00.000Z", prompts = listOf("one", "two"))),
    )

    @Test fun voice() = both("voice", SettingsPage.Voice, tall = 3900, wideTall = 3300) { CruSettingsScreen(cru) }

    /** No spending limit: empty boxes that say so. */
    @Test fun voiceNoLimit() = both("voice-no-limit", SettingsPage.Voice, tall = 3900, wideTall = 3300) { CruSettingsScreen(cru.copy(server = voice.copy(monthlyLimitUsd = 100_000.0, deepgramLimitUsd = 100_000.0))) }

    @Test fun voiceFile() = both("voice-file", SettingsPage.Voice, tall = 3900, wideTall = 3300) { CruSettingsScreen(cru, file = "user.md") }

    /** An older server: no brain, no screen-close time, no Admin key flag. Those rows are left out. */
    @Test fun voiceOlderServer() = both("voice-older-server", SettingsPage.Voice, tall = 1700, wideTall = 1500) {
        CruSettingsScreen(CruSettingsUi(
            server = voice.copy(brain = "", cliIdleMinutes = 0, screenCloseSeconds = 0, anthropicAdminKeySet = null, adminCapable = null, away = null, effort = "", efforts = emptyList()),
            deepgram = cru.deepgram, now = now,
        ))
    }

    private val games = KidGames(listOf(
        KidGame("letters", "Letters", listOf("letters"), "2-5", 3, "builtin"),
        KidGame("shapes", "Shape train", listOf("shapes"), "2-4", 2, "workshop", isNew = true, hasPrev = true, changedByWorkshop = true),
        KidGame("sort", "Sort the socks", listOf("matching"), "3-5", 1, "workshop", enabled = false),
    ))
    private val progress = KidProgress("month", listOf(
        KidArea("letters", "Letters", "Names and sounds", 3.0, "up", listOf(KidPoint("2026-12-01", 2.0, 0.3), KidPoint("2026-12-10", 2.5, 0.5), KidPoint("2026-12-18", 3.0, 0.8)), listOf("s", "t"), listOf("a", "b")),
        KidArea("counting", "Counting", "To ten", 2.0, "steady", listOf(KidPoint("2026-12-01", 2.0, 0.5), KidPoint("2026-12-18", 2.0, 0.5))),
    ), notes = listOf("Loves trains."))

    @Test fun kid() = both("kid", SettingsPage.Kid, tall = 2300, wideTall = 2000) {
        KidPageScreen(KidPageState(Load.Ready(KidStatus(pinSet = true, parentName = "Dad")), voice, progress = Load.Ready(progress), games = games, friend = "Likes trains and bananas.", now = now))
    }

    @Test fun kidOnNow() = both("kid-on", SettingsPage.Kid, tall = 1600, wideTall = 1400) {
        KidPageScreen(KidPageState(Load.Ready(KidStatus(on = true, since = now - 20 * 60_000L, pinSet = true, playing = "Letters")), voice, progress = Load.Ready(progress), games = games, now = now))
    }

    @Test fun kidNoPin() = both("kid-no-pin", SettingsPage.Kid) { KidPageScreen(KidPageState(Load.Ready(KidStatus()), voice, progress = Load.Ready(KidProgress()), now = now)) }

    // ─── Notifications ───

    @Test fun notifications() = both("notifications", SettingsPage.Notifications, tall = 1700, wideTall = 1500) {
        NotificationsScreen(NotificationsState(
            Load.Ready(listOf(
                NotifyChannel("inbox", "Crundi inbox", "Always on. Messages, pictures, files, questions and reports for you are kept here first.", enabled = true, alwaysOn = true),
                NotifyChannel("telegram", "Telegram", "Messages to your Telegram chat.", enabled = true, telegram = TelegramChannel("123456789", "connected", true, "crundi_bot")),
                NotifyChannel("mobile", "Phone app", "Notifications on paired phones", enabled = true),
            )),
            Load.Ready(settings.notifyPrefs),
        ))
    }

    // ─── Access ───

    private val auth = AuthConfig(
        telegram = true, telegramAvailable = true, passwordSet = true,
        oauth = OAuthConfigs(
            google = OAuthView(configured = true, clientId = "1048572-abc.apps.googleusercontent.com", secretSet = true, allowed = "me@example.com", verified = false),
            github = OAuthView(),
        ),
        callbackUrls = mapOf("google" to "https://dev.example.com/api/auth/oauth/google/callback", "github" to "https://dev.example.com/api/auth/oauth/github/callback"),
        telegramBot = TelegramBot(tokenSet = true, allowedUsername = "faruhaan", botUsername = "crundi_bot", status = "connected", chatId = "123456789"),
    )

    @Test fun signIn() = both("signin", SettingsPage.SignIn, tall = 1000) { SignInScreen(SignInState(Load.Ready(auth))) }

    @Test fun signInGoogle() = both("signin-google", SettingsPage.SignIn) { SignInScreen(SignInState(Load.Ready(auth)), form = "google") }

    @Test fun signInOlderServer() = both("signin-older-server", SettingsPage.SignIn) { SignInScreen(SignInState(Load.Ready(null))) }

    private val lock = PcLock(auto = PcAutoLock(true, 10, "full"), pinSet = true)

    @Test fun pin() = both("pin", SettingsPage.Pin) { PinPageScreen(PinPageState(Load.Ready(KidStatus(pinSet = true)), lock)) }

    @Test fun pinNotSet() = both("pin-not-set", SettingsPage.Pin) { PinPageScreen(PinPageState(Load.Ready(KidStatus()), lock.copy(pinSet = false, auto = PcAutoLock()))) }

    @Test fun pinForm() = both("pin-form", SettingsPage.Pin) { PinPageScreen(PinPageState(Load.Ready(KidStatus(pinSet = true)), lock), form = "pin") }

    @Test fun sessions() = both("sessions", SettingsPage.Sessions) { SessionsScreen(SessionsState(Load.Ready(FakeApi.model<List<LoginSession>>("sessions", "sessions")), now = now)) }

    @Test fun phone() = both("phone", SettingsPage.Phone) {
        PhonePageScreen(PhonePageState(Load.Ready(PushStatus(hasKey = true, keyHint = "x7Qa", relayUrl = "https://push.example.com", contact = PushContact(telegram = "crundi"), devices = listOf(PushDevice("d1", "Pixel 7"), PushDevice("d2", "Galaxy Tab"))))))
    }

    @Test fun phoneFailed() = both("phone-failed", SettingsPage.Phone) { PhonePageScreen(PhonePageState(Load.Failed("The server cannot be reached."), note = Actions.Note("The test was not sent", true))) }

    @Test fun phonePair() {
        onPhone()
        shoot("settings-phone-pair-390") { DsTheme { ConnectPhoneBody(PairShow(PairCode("ABCD-1234", "crundi://pair?s=https%3A%2F%2Fdev.example.com&c=ABCD-1234"), left = 280)) } }
    }

    // ─── The kid mode card, over the Workbench ───

    @Test fun kidCard() {
        onPhone()
        val on = KidStatus(on = true, since = now - 20 * 60_000L, playing = "Letters", pinSet = true)
        shoot("kid-card-390") { KidCard(on, now = now) }
        shoot("kid-card-paused-390") { KidCard(on.copy(paused = true, extraMinutes = 15), now = now) }
        shoot("kid-card-asking-390") { KidCard(on.copy(asks = listOf(mv.obitech.crundi.api.KidAsk("a1", "game", "May I start a new game?"))), now = now, onAsk = {}) }
        // As Cru's screen holds it, 16 from each side.
        shoot("kid-note-asking-390") { Box(Modifier.padding(horizontal = DsDimens.S4)) { mv.obitech.crundi.voice.KidOnNote(on.copy(asks = listOf(mv.obitech.crundi.api.KidAsk("a1", "game", "May I start a new game?"))), {}, {}, now = now) } }
        shoot("kid-card-folded-390") { KidCard(on, now = now, folded = true) }
        shoot("kid-card-failed-390") { KidCard(on, error = "The server cannot be reached.", now = now) }
        onWide()
        shoot("kid-card-1280") { KidCard(on, now = now) }
    }

    @Test fun backupDue() {
        onPhone()
        shoot("backup-due-390") { BackupDueCard() }
        onWide()
        shoot("backup-due-1280") { BackupDueCard() }
    }
}
