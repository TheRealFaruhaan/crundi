package mv.obitech.crundi.voice

import android.Manifest
import android.app.role.RoleManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.speech.tts.TextToSpeech
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import mv.obitech.crundi.AppGraph
import mv.obitech.crundi.Servers
import mv.obitech.crundi.UrgentAlerts
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.VoiceApi
import androidx.compose.runtime.remember
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.repeatOnLifecycle
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.operations.Actions
import mv.obitech.crundi.ui.operations.SettingsAsk
import mv.obitech.crundi.ui.operations.SettingsButtons
import mv.obitech.crundi.ui.operations.SettingsCard
import mv.obitech.crundi.ui.operations.SettingsColumn
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.operations.SettingsPageFrame
import mv.obitech.crundi.ui.operations.SettingsPart
import mv.obitech.crundi.ui.operations.SettingsPickRow
import mv.obitech.crundi.ui.operations.SettingsQuestion
import mv.obitech.crundi.ui.operations.SettingsWords
import mv.obitech.crundi.ui.operations.question
import mv.obitech.crundi.ui.operations.withNow
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.CrundiTheme
import java.util.Locale

/** Everything the voice settings screen shows. */
data class VoiceSettingsUi(
    val enabled: Boolean = true,
    /** Crundi holds Android's assistant role (mode A is set up). */
    val isAssistant: Boolean = false,
    val host: String = "",
    /**
     * The server's voice for Cru (ttsVoice): "" when each device speaks with
     * its own, a Deepgram voice otherwise; null until the server has said.
     */
    val sharedVoice: String? = null,
    val device: List<DeviceVoice> = emptyList(),
    val deviceChosen: String = "",
    /** What was just done, or ([noteBad]) could not be. */
    val note: String = "",
    val noteBad: Boolean = false,
    /** "Hey Cru" (Phase 6): this build has the keyword spotter for this phone. */
    val wake: WakeUi = WakeUi(),
)

/** The "Hey Cru" section. */
data class WakeUi(
    val supported: Boolean = true,
    val inApp: Boolean = false,
    /** Background listening is on. */
    val background: Boolean = false,
    /** The settings choice, minutes; 0 = until turned off (D7). */
    val minutes: Int = HeyCrundiPlan.DEFAULT_MINUTES,
    /** "24 min left", "Until you turn it off". */
    val left: String = "",
    /** Who has the microphone for the wake word now. */
    val listening: HeyCrundiPlan.Listener = HeyCrundiPlan.Listener.None,
    /** Full-screen notifications are allowed: heard in the background, the voice screen opens over the lock screen. */
    val fullScreen: Boolean = true,
    /** The microphone's time after the last thing said or answered, seconds. */
    val micSeconds: Int = 30,
    /** Then the screen stays on, listening for "Hey Cru", this many minutes. */
    val screenMinutes: Int = 2,
    /** "Hey Cru" has been trained on the owner's voice ("6 Nov"); empty until it has. */
    val trainedOn: String = "",
    /** Only the owner's voice wakes Cru (the profile has his voice, WakeVoice). */
    val ownerOnly: Boolean = false,
)

class VoiceSettingsEvents(
    val onBack: () -> Unit = {},
    val onEnabled: (Boolean) -> Unit = {},
    val onAssistantSettings: () -> Unit = {},
    /** Cru's own settings, on the server: the Settings tab's Voice assistant page. */
    val onCruSettings: () -> Unit = {},
    val onPickDevice: (String) -> Unit = {},
    val onPreviewDevice: (String) -> Unit = {},
    val onTry: () -> Unit = {},
    val onWakeInApp: (Boolean) -> Unit = {},
    val onTrain: () -> Unit = {},
    val onForget: () -> Unit = {},
    val onWakeBackground: (Boolean) -> Unit = {},
    val onWakeMinutes: (Int) -> Unit = {},
    val onMicSeconds: (Int) -> Unit = {},
    val onScreenMinutes: (Int) -> Unit = {},
    val onFullScreen: () -> Unit = {},
    val onNoteShown: () -> Unit = {},
)

/**
 * App settings > Voice assistant: what belongs to this phone. On or off, how
 * to open it (D33's two modes), the microphone and screen times, "Hey Cru",
 * and the phone's own voice. Cru's settings on the server (brain, model,
 * Deepgram voice, spending, keys, notebook), shared by every device, are in
 * the Settings tab's Voice assistant page (CruSettings.kt), linked from here.
 */
class VoiceSettingsActivity : ComponentActivity() {
    private var ui by mutableStateOf(VoiceSettingsUi())
    private var client: CrundiClient? = null
    private var tts: TextToSpeech? = null
    /** What to do once the microphone (and notifications) are allowed. */
    private var afterGrant: (() -> Unit)? = null
    private val askMic = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r ->
        HeyCrundi.refresh()
        if (r[Manifest.permission.RECORD_AUDIO] == true || micGranted()) afterGrant?.invoke()
        else ui = ui.copy(note = "Hey Cru needs the microphone. Allow it in Android's settings for Crundi.", noteBad = true)
        afterGrant = null
        wakeRefresh()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val server = Servers.current(this)
        client = server?.let { AppGraph.forServer(this, it).api }
        ui = ui.copy(host = server?.host.orEmpty(), enabled = VoicePrefs.enabled(this), deviceChosen = VoicePrefs.deviceVoice(this))
        setContent {
            CrundiTheme {
                Box(Modifier.fillMaxSize().background(DsColors.Bg0).safeDrawingPadding()) {
                    VoiceSettingsScreen(ui, events())
                }
            }
        }
        listDeviceVoices(this) { ui = ui.copy(device = it) }
        load()
        // "Hey Cru stopped, tap to resume": the tap is in front, so the microphone may start again.
        if (intent?.getBooleanExtra(HeyCrundiService.EXTRA_RESUME, false) == true && micGranted()) HeyCrundiService.resume(this)
        lifecycleScope.launch { HeyCrundi.listening.collect { wakeRefresh() } }
        // The time left in words, while the screen is in front and background listening counts down: the same words draw nothing.
        lifecycleScope.launch { repeatOnLifecycle(Lifecycle.State.RESUMED) { while (isActive) { delay(15_000); if (ui.wake.background) wakeRefresh() } } }
    }

    override fun onResume() {
        super.onResume()
        ui = ui.copy(isAssistant = holdsAssistant(this))
        wakeRefresh()
    }

    private fun micGranted() = checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    private fun wakeRefresh() {
        val on = VoicePrefs.wakeOn(this)
        ui = ui.copy(wake = WakeUi(
            supported = WakeWordEngine.supported(this),
            inApp = VoicePrefs.wakeInApp(this),
            background = on,
            minutes = VoicePrefs.wakeMinutes(this),
            left = if (on) HeyCrundiPlan.timeLeft(System.currentTimeMillis(), VoicePrefs.wakeDeadline(this)) else "",
            listening = HeyCrundi.listening.value,
            fullScreen = UrgentAlerts.fullScreenGranted(this),
            micSeconds = VoicePrefs.silenceSeconds(this),
            screenMinutes = VoicePrefs.screenAwakeMinutes(this),
            ownerOnly = WakeProfiles.get(this)?.hasVoice() == true,
            trainedOn = WakeProfiles.get(this)?.let { p -> runCatching { java.time.format.DateTimeFormatter.ofPattern("d MMM").format(java.time.Instant.parse(p.trainedAt).atZone(java.time.ZoneId.systemDefault())) }.getOrDefault("yes").ifEmpty { "yes" } }.orEmpty(),
        ))
    }

    /** Run [then] with the microphone allowed, asking first if need be (notifications too, for background listening's). */
    private fun withMic(then: () -> Unit) {
        if (micGranted()) { then(); return }
        afterGrant = then
        val ask = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33) ask += Manifest.permission.POST_NOTIFICATIONS
        askMic.launch(ask.toTypedArray())
    }

    override fun onDestroy() {
        tts?.shutdown()
        super.onDestroy()
    }

    private fun voice(): VoiceApi? = client?.voice

    /** The server's voice for Cru, so the phone's own shows as chosen only when it is the one used. Best effort. */
    private fun load() {
        val v = voice() ?: return
        lifecycleScope.launch { runCatching { v.settings() }.getOrNull()?.let { ui = ui.copy(sharedVoice = it.ttsVoice) } }
    }

    private fun events() = VoiceSettingsEvents(
        onBack = { finish() },
        onEnabled = { on ->
            VoicePrefs.setEnabled(this, on)
            // "Cru" in the share sheet comes and goes with it (Cru has no launcher icon of its own any more).
            for (alias in listOf("ShareToCru")) packageManager.setComponentEnabledSetting(
                ComponentName(this, "$packageName.voice.$alias"),
                if (on) PackageManager.COMPONENT_ENABLED_STATE_DEFAULT else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.DONT_KILL_APP,
            )
            ui = ui.copy(enabled = on)
        },
        onAssistantSettings = { openAssistantSettings() },
        onCruSettings = { openCruSettings() },
        onPickDevice = { name ->
            VoicePrefs.setDeviceVoice(this, name)
            ui = ui.copy(deviceChosen = name, noteBad = false, note = if (ui.sharedVoice.isNullOrEmpty()) "Cru will speak with this voice on this phone" else "Saved. Cru speaks with this voice once its settings say each device's own voice.")
        },
        onPreviewDevice = { previewDevice(it) },
        onTry = { startActivity(Intent(this, VoiceActivity::class.java)) },
        onMicSeconds = { v -> VoicePrefs.setSilenceSeconds(this, v); wakeRefresh() },
        onScreenMinutes = { v -> VoicePrefs.setScreenAwakeMinutes(this, v); wakeRefresh() },
        onTrain = { startActivity(Intent(this, WakeTrainActivity::class.java)) },
        onForget = {
            WakeProfiles.forget(this); HeyCrundiService.stop(this); HeyCrundi.setInApp(false); HeyCrundi.profileChanged()
            ui = ui.copy(noteBad = false, note = "Hey Cru forgot your voice. Train it again to use it.")
            wakeRefresh()
        },
        onNoteShown = { ui = ui.copy(note = "", noteBad = false) },
        onWakeInApp = { on ->
            if (on) withMic { HeyCrundi.setInApp(true); ui = ui.copy(noteBad = false, note = "Say \"Hey Cru\" while Crundi is open"); wakeRefresh() }
            else { HeyCrundi.setInApp(false); wakeRefresh() }
        },
        onWakeBackground = { on ->
            if (on) withMic {
                val m = VoicePrefs.wakeMinutes(this)
                HeyCrundiService.start(this, m)
                ui = ui.copy(noteBad = false, note = if (m == HeyCrundiPlan.UNTIL_OFF) "Listening for \"Hey Cru\" until you turn it off" else "Listening for \"Hey Cru\" for ${HeyCrundiPlan.label(m)}")
                wakeRefresh()
            } else { HeyCrundiService.stop(this); wakeRefresh() }
        },
        onWakeMinutes = { m ->
            VoicePrefs.setWakeMinutes(this, m)
            // On already: the new choice starts now.
            if (VoicePrefs.wakeOn(this) && micGranted()) HeyCrundiService.start(this, m)
            wakeRefresh()
        },
        onFullScreen = {
            if (Build.VERSION.SDK_INT >= 34) runCatching { startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, android.net.Uri.parse("package:$packageName"))) }
        },
    )

    private fun previewDevice(name: String) {
        val say = { t: TextToSpeech ->
            t.voices?.firstOrNull { it.name == name }?.let { t.setVoice(it) } ?: t.setLanguage(Locale.UK)
            t.speak(SAMPLE, TextToSpeech.QUEUE_FLUSH, null, "preview")
        }
        tts?.let { say(it); return }
        var made: TextToSpeech? = null
        made = TextToSpeech(this) { st -> if (st == TextToSpeech.SUCCESS) made?.let { tts = it; say(it) } }
    }

    /** The Settings tab's Voice assistant page, in the main window, on this server. */
    private fun openCruSettings() {
        val id = Servers.current(this)?.id.orEmpty()
        startActivity(
            Intent(this, mv.obitech.crundi.MainActivity::class.java).setAction("open:$id:/settings/voice")
                .putExtra(mv.obitech.crundi.Notifier.EXTRA_SERVER, id).putExtra(mv.obitech.crundi.Notifier.EXTRA_PATH, "/settings/voice")
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        )
    }

    private fun openAssistantSettings() {
        val tries = listOf(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS), Intent(Settings.ACTION_VOICE_INPUT_SETTINGS), Intent(Settings.ACTION_SETTINGS))
        for (i in tries) if (runCatching { startActivity(i) }.isSuccess) return
    }

    companion object {
        const val SAMPLE = "Good evening, Sir. Everything is running smoothly, and the kanban board is in order."
        const val RECOMMENDED = "aura-2-draco-en"

        fun holdsAssistant(ctx: Context): Boolean =
            if (Build.VERSION.SDK_INT >= 29) runCatching { ctx.getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_ASSISTANT) == true }.getOrDefault(false)
            else false
    }
}

/** Dollars as shown: "50", "12.50". */
fun fmtUsd(v: Double): String = if (v >= 100 || v == Math.floor(v)) "%.0f".format(Locale.US, v) else "%.2f".format(Locale.US, v)

/**
 * What belongs to this phone, on the settings' own page: Cru's settings on the server, how to open Cru, the voice
 * screen's times, "Hey Cru" and the phone's own voice.
 */
@Composable
fun VoiceSettingsScreen(ui: VoiceSettingsUi, ev: VoiceSettingsEvents) {
    var asking by remember { mutableStateOf<SettingsQuestion?>(null) }
    SettingsPageFrame(
        SettingsPage.Voice, note = if (ui.note.isEmpty()) null else Actions.Note(ui.note, ui.noteBad), onCloseNote = ev.onNoteShown, onBack = ev.onBack, title = "Voice assistant on this phone", up = true,
    ) {
        SettingsColumn {
            SettingsPart {
                SettingsCard {
                    DsSettingSwitch("Voice assistant", ui.enabled, ev.onEnabled, desc = if (ui.enabled) "Ask Cru anything about your projects, by voice." else "The side key and Cru do nothing.")
                    // On the server, the same on every device: the Settings tab's Voice assistant page.
                    DsSettingRow(
                        "Cru's settings", onClick = ev.onCruSettings,
                        desc = (if (ui.host.isEmpty()) "Shared by every device" else "On ${ui.host}, shared by every device") + ": brain, model, voice, talking speed, spending, keys and notebook.",
                    )
                }
            }
            OpeningPart(ui.isAssistant, ev)
            TimesPart(ui.wake, ev)
            HeyCruPart(ui.wake, ui.isAssistant, ev) { asking = it }
            PhoneVoicesPart(ui, ev)
        }
    }
    SettingsAsk(asking) { asking = null }
}

/** The two ways to open Cru (D33). */
@Composable
private fun OpeningPart(isAssistant: Boolean, ev: VoiceSettingsEvents) = SettingsPart("How to open it") {
    SettingsCard {
        DsSettingRow(
            "Hold the side key",
            desc = (if (isAssistant) "Crundi is the digital assistant. " else "Not set up: make Crundi the phone's digital assistant app. ") + "Works on the lock screen. While Crundi is the assistant, \"Hey Google\" does not work.",
        ) { DsButton("Choose", ev.onAssistantSettings, small = true, hint = "Choose the digital assistant") }
        DsSettingRow(
            "From Crundi, or as a bubble",
            desc = "The phone keeps its own assistant. Tap Cru on the top bar, say \"Hey Cru\", or float it over any app: on the voice screen, the menu, Float as a bubble.",
        ) { DsButton("Try Cru", ev.onTry, small = true, icon = "mic") }
    }
    SettingsWords("For the side key: Settings > Apps > Choose default apps > Digital assistant app > Crundi. On Samsung, also Advanced features > Side button > Press and hold > Digital assistant.")
}

/** Winding down: the microphone, then "Hey Cru", then sleep. */
@Composable
private fun TimesPart(w: WakeUi, ev: VoiceSettingsEvents) = SettingsPart("On the voice screen") {
    SettingsCard {
        SettingsPickRow(
            "Microphone stays on", "${w.micSeconds}", withNow(listOf(15, 30, 60, 120, 300), w.micSeconds).map { "$it" to if (it < 60) "$it s" else "${it / 60} min" }, { ev.onMicSeconds(it.toInt()) },
            desc = "After the last thing you said or Cru answered, then it stops recording. Noise in the room does not keep it on.",
        )
        SettingsPickRow(
            "Then the screen stays on", "${w.screenMinutes}", withNow(listOf(1, 2, 5, 10), w.screenMinutes).map { "$it" to "$it min" }, { ev.onScreenMinutes(it.toInt()) },
            desc = if (w.supported && w.trainedOn.isNotEmpty()) "Listening for \"Hey Cru\" alone, which starts again where you left off." else if (w.supported) "Listening for \"Hey Cru\" meanwhile, once it is trained." else null,
        )
    }
    SettingsWords(
        (if (w.supported && w.trainedOn.isNotEmpty()) "Listening for \"Hey Cru\" here is done on the phone: nothing is sent meanwhile, and the Hey Cru switches below need not be on. " else "") +
            "After that the phone may sleep as usual. When the voice screen closes is one of Cru's settings.",
    )
}

/** "Hey Cru" (D3 to D7): trained first (the owner's own voice, five times), then the switches. */
@Composable
private fun HeyCruPart(w: WakeUi, isAssistant: Boolean, ev: VoiceSettingsEvents, onAsk: (SettingsQuestion) -> Unit) = SettingsPart("Hey Cru") {
    if (!w.supported) {
        SettingsWords("This build of Crundi has no wake word for this phone's processor.", tone = DsAlertTone.Warn)
        return@SettingsPart
    }
    if (w.trainedOn.isEmpty()) {
        SettingsWords("Say \"Hey Cru\" five times so it learns your voice: it wakes for you, and not for \"crew\" on the television. Takes a minute; the recordings stay on this phone.")
        SettingsButtons { DsButton("Train Hey Cru", ev.onTrain, variant = DsButtonVariant.Primary, icon = "mic") }
        return@SettingsPart
    }
    SettingsCard {
        DsSettingSwitch("In the app", w.inApp, ev.onWakeInApp, desc = "While Crundi is open, say \"Hey Cru\" to open the voice screen. Heard on the phone; nothing is sent until it opens.")
        DsSettingSwitch(
            "In the background", w.background, ev.onWakeBackground,
            desc = if (w.background) "Listening with the screen off. " + w.left + "." else "Listens with the screen off and the app closed, for as long as you choose.",
        )
        SettingsPickRow("How long", "${w.minutes}", withNow(HeyCrundiPlan.CHOICES, w.minutes).map { "$it" to HeyCrundiPlan.label(it) }, { ev.onWakeMinutes(it.toInt()) }, inset = true)
        // The owner's voice check on each Hey Cru (WakeVoice): on, or a training from before it (or without the model).
        DsSettingRow(
            "Trained on your voice", value = w.trainedOn,
            desc = if (w.ownerOnly) "Only your voice wakes Cru." else "Any voice wakes Cru: the voice check is not set up for this training. Train again to add it.",
        )
    }
    if (w.listening != HeyCrundiPlan.Listener.None) DsAlertLine(
        DsAlertTone.Done, icon = "mic",
        text = when (w.listening) { HeyCrundiPlan.Listener.Background -> "Listening now, in the background"; HeyCrundiPlan.Listener.Screen -> "Listening now, on the voice screen"; else -> "Listening now, while Crundi is open" },
    )
    SettingsButtons {
        DsButton("Train again", ev.onTrain, icon = "mic")
        DsButton("Forget", { onAsk(question("Forget your voice?", "Hey Cru stops listening until it is trained again.", "Forget", danger = true, onYes = ev.onForget)) }, variant = DsButtonVariant.Danger)
    }
    SettingsWords("Listening uses some battery, and Android shows the green microphone dot while it does. On Samsung, add Crundi to Settings > Battery > Background usage limits > Never sleeping apps, or the phone may stop it; if it does, a notification offers to resume. \"Hey Cru\" can also turn it on for a while: \"keep listening for an hour\".")
    if (!isAssistant && !w.fullScreen) {
        SettingsWords("Heard with the phone locked, the voice screen opens over the lock screen only with full-screen notifications allowed; otherwise it shows a notification to tap.")
        SettingsButtons { DsButton("Allow full-screen notifications", ev.onFullScreen, icon = "bell") }
    }
}

/** The phone's own voice (D34): used when Cru's settings say each device's own. */
@Composable
private fun PhoneVoicesPart(ui: VoiceSettingsUi, ev: VoiceSettingsEvents) = SettingsPart("This phone's voice") {
    val gb = ui.device.filter { it.locale.equals("en-GB", true) }
    val picked = DeviceVoices.pick(ui.device, ui.deviceChosen)?.name
    if (gb.isNotEmpty()) SettingsCard {
        for (v in gb) DsSettingRow(
            v.name,
            desc = listOf(v.locale, if (v.needsNetwork) "needs the network" else "on the phone", if (!v.installed) "not downloaded" else "", if (v.name == DeviceVoices.PREFERRED) "the default" else "").filter { it.isNotEmpty() }.joinToString(", "),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsButton("Hear", { ev.onPreviewDevice(v.name) }, small = true, icon = "play")
                DsButton(if (v.name == picked) "In use" else "Use", { ev.onPickDevice(v.name) }, small = true, enabled = v.name != picked)
            }
        }
    } else SettingsWords("The phone's text-to-speech has no British English voice.")
    SettingsWords(
        if (ui.sharedVoice.isNullOrEmpty()) "Cru speaks with the phone's own text-to-speech, in the voice you pick here."
        else "Cru speaks with a Deepgram voice now. The voice picked here is used when Cru's settings say each device's own voice, or when Deepgram is not available.",
    )
}
