package mv.obitech.crundi

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.operations.SettingsAsk
import mv.obitech.crundi.ui.operations.SettingsQuestion
import mv.obitech.crundi.ui.operations.question
import mv.obitech.crundi.ui.pair.AppSettingsScreen
import mv.obitech.crundi.ui.pair.SettingItem
import mv.obitech.crundi.ui.pair.SettingSection

/**
 * This phone (Settings › This device): what the phone lets the app do, and the servers it is paired with. Everything
 * about a server itself is on that server's pages of Settings; this belongs to the app here.
 *
 * It is read again each time it comes back to the front, because most of what it shows is changed somewhere else: in
 * Android's own settings, which its buttons open. In the app it is a page of Settings; [SettingsActivity] shows the same
 * where there is no server open (a notification, a bubble).
 */
class PhoneSettings(private val activity: ComponentActivity, private val request: (String) -> Unit, private val done: () -> Unit) {
    var sections by mutableStateOf<List<SettingSection>>(emptyList())
        private set
    var asking by mutableStateOf<SettingsQuestion?>(null)

    private fun has(permission: String) = activity.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private fun appDetails() = activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${activity.packageName}")))
    private fun liveSettings() {
        runCatching { activity.startActivity(Intent("android.settings.MANAGE_APP_PROMOTED_NOTIFICATIONS").putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)) }.onFailure { notificationSettings() }
    }
    private fun dndAccessSettings() {
        runCatching { activity.startActivity(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)) }.onFailure { notificationSettings() }
    }
    /** Android 14 and up: this app's "full-screen notifications" switch. */
    private fun fullScreenSettings() {
        if (Build.VERSION.SDK_INT >= 34) runCatching {
            activity.startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, android.net.Uri.parse("package:${activity.packageName}")))
            return
        }
        notificationSettings()
    }
    private fun notificationSettings() = activity.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName))

    /** Ask for a permission if Android will still show the question; otherwise send the person to where it can be changed. */
    private fun ask(permission: String) {
        val prefs = activity.getSharedPreferences("crundi", Context.MODE_PRIVATE)
        val askedBefore = prefs.getBoolean("asked.$permission", false)
        // After a refusal Android may stop showing the question at all. It
        // says so only through this call, and only once it has been asked.
        if (askedBefore && !activity.shouldShowRequestPermissionRationale(permission)) { appDetails(); return }
        prefs.edit().putBoolean("asked.$permission", true).apply()
        request(permission)
    }

    private fun notifications(): SettingSection {
        val prefs = activity.getSharedPreferences("crundi", Context.MODE_PRIVATE)
        val out = ArrayList<SettingItem>()
        val notify = NotificationManagerCompat.from(activity).areNotificationsEnabled()
        out += when {
            !Push.available -> SettingItem.Line("Notifications", "This build was made without notifications.")
            notify -> SettingItem.Line("Notifications", "Allowed", true, "Manage") { notificationSettings() }
            else -> SettingItem.Line("Notifications", "Blocked. Claude finishing, or needing you, will not reach this phone.", false, "Allow") {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) ask(Manifest.permission.POST_NOTIFICATIONS) else notificationSettings()
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val nm = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val pref = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) nm.bubblePreference else NotificationManager.BUBBLE_PREFERENCE_ALL
            val (state, good) = when (pref) {
                NotificationManager.BUBBLE_PREFERENCE_ALL -> "Any chat can float as a bubble" to true
                NotificationManager.BUBBLE_PREFERENCE_SELECTED -> "Only chats you choose can float as a bubble" to true
                else -> "Off. Chats cannot float as bubbles." to false
            }
            out += SettingItem.Line("Bubbles", state + if (Build.MANUFACTURER.equals("samsung", true)) "\nOn Samsung, also set Notifications, Advanced settings, Floating notifications to Bubbles." else "", good, "Manage") {
                runCatching { activity.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_BUBBLE_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)) }.onFailure { notificationSettings() }
            }
            out += SettingItem.Switch("Bubbles when you leave", prefs.getBoolean(MainActivity.PREF_BUBBLE_ON_LEAVE, true), "Chats that are working, or waiting for you, get a bubble when you leave the app.") { on ->
                prefs.edit().putBoolean(MainActivity.PREF_BUBBLE_ON_LEAVE, on).apply(); draw()
            }
        } else out += SettingItem.Line("Bubbles", "Need Android 11 or newer.")

        out += when (LiveCards.chipAllowed(activity)) {
            true -> SettingItem.Line("Live card", "While Claude works, a chip in the status bar and a card on the lock screen.", true, "Manage") { liveSettings() }
            false -> SettingItem.Line("Live card", "The status bar chip is turned off. The card still shows among your notifications.", false, "Allow") { liveSettings() }
            null -> SettingItem.Line("Live card", "Shown among your notifications while Claude works. The status bar chip needs Android 16 or newer.")
        }
        return SettingSection("Notifications", out)
    }

    /** Urgent alerts: what rings, how, and for how long. */
    private fun urgent(): SettingSection? {
        if (!Push.available) return null
        val out = ArrayList<SettingItem>()
        // Through Do Not Disturb only if the person says so here AND grants the access in Android's settings.
        // Whatever the state, the channel follows it (made or removed).
        Notifier.urgentDndChannel(activity)
        val dndOn = UrgentAlerts.dndOptIn(activity)
        out += SettingItem.Switch(
            "Ring through Do Not Disturb", dndOn, "At alarm volume. Off: urgent alerts stay silent while Do Not Disturb is on.",
        ) { on ->
            UrgentAlerts.setDndOptIn(activity, on)
            if (on && !UrgentAlerts.dndGranted(activity)) dndAccessSettings() else draw()
        }
        if (dndOn && !UrgentAlerts.dndGranted(activity)) out += SettingItem.Line("Do Not Disturb access", "Android has not given it to Crundi, so urgent alerts stay silent in Do Not Disturb.", false, "Allow") { dndAccessSettings() }
        // Full screen, like an alarm clock: the person's choice, and on Android 14 and up also Android's switch for this app.
        val fullOn = UrgentAlerts.fullScreenOptIn(activity)
        out += SettingItem.Switch(
            "Fill the screen", fullOn, "On a locked or sleeping phone an urgent alert lights up the screen like an alarm: slide right to attend, left to dismiss. Off: a notification at the top.",
        ) { on ->
            UrgentAlerts.setFullScreenOptIn(activity, on)
            if (on && !UrgentAlerts.fullScreenGranted(activity)) fullScreenSettings() else draw()
        }
        if (fullOn && !UrgentAlerts.fullScreenGranted(activity)) out += SettingItem.Line("Full-screen notifications", "Android has not allowed them for Crundi, so urgent alerts stay a notification.", false, "Allow") { fullScreenSettings() }
        // How long it rings before it counts as unanswered (and alert_user, waiting on it, hears "no answer").
        out += SettingItem.Choice(
            "Ring for", UrgentAlerts.ringMinutes(activity).toString(), UrgentAlerts.RING_RANGE.map { DsOption("$it", "$it minute" + if (it == 1) "" else "s") },
            "Then it stops and counts as unanswered. Snooze brings one back after 5, 15, 30 or 60 minutes.",
        ) { UrgentAlerts.setRingMinutes(activity, it.toInt()); draw() }
        for (s in Servers.all(activity)) out += SettingItem.Switch(
            "From ${s.host}", UrgentAlerts.serverOn(activity, s.id), "Claude can ring this phone until you look, at most 3 times an hour. Off: they come as ordinary notifications.",
        ) { on -> UrgentAlerts.setServerOn(activity, s.id, on); draw() }
        return SettingSection("Urgent alerts", out)
    }

    private fun permissions(): SettingSection {
        val cam = has(Manifest.permission.CAMERA)
        val mic = has(Manifest.permission.RECORD_AUDIO)
        return SettingSection("Permissions", listOf(
            SettingItem.Line("Camera", if (cam) "Allowed. Used to scan the pairing picture, and to take a photo for a chat." else "Not allowed. Needed to scan the pairing picture.", cam, if (cam) "Manage" else "Allow") {
                if (cam) appDetails() else ask(Manifest.permission.CAMERA)
            },
            SettingItem.Line("Microphone", if (mic) "Allowed. Used only when you record sound." else "Not allowed. Only needed to record sound.", if (mic) true else null, if (mic) "Manage" else "Allow") {
                if (mic) appDetails() else ask(Manifest.permission.RECORD_AUDIO)
            },
            SettingItem.Line("Files", "Downloads are saved to the phone's Downloads folder. Android asks for no permission for that, and files you attach are picked one at a time."),
            SettingItem.Line("Android's settings for Crundi", "Storage used, battery, and every permission in one place.", action = "Open") { appDetails() },
        ))
    }

    private fun voice(): SettingSection {
        val on = mv.obitech.crundi.voice.VoicePrefs.enabled(activity)
        val caps = Servers.current(activity)?.let { ServerCaps.get(activity, it.id) }.orEmpty()
        val missing = caps.isNotEmpty() && mv.obitech.crundi.api.VoiceApi.CAPABILITY !in caps
        val state = when {
            missing -> "The open server does not have the voice assistant yet. Update the server to use it."
            !on -> "Off"
            mv.obitech.crundi.voice.VoiceSettingsActivity.holdsAssistant(activity) -> "On. Hold the side key to talk to Cru, on the lock screen too."
            else -> "On. Open Cru, or make Crundi the digital assistant to use the side key."
        }
        return SettingSection("Cru", listOf(SettingItem.Go("Voice assistant on this phone", state, if (missing) false else null) { activity.startActivity(Intent(activity, mv.obitech.crundi.voice.VoiceSettingsActivity::class.java)) }))
    }

    private fun secretPins(): SettingSection {
        val pins = BiometricPins.store(activity)
        // The enrolled biometrics changed: Android destroyed the key, so the PINs are useless.
        val forgottenNow = pins.enabled && pins.list().isNotEmpty() && !PinKey.stillValid()
        if (forgottenNow) pins.forgetAll()
        return SettingSection("Secret PINs", PinSettings.items(
            BiometricPins.available(activity), pins.enabled, pins.list(), forgottenNow,
            toggle = { if (pins.enabled) { pins.enabled = false; PinKey.delete() } else pins.enabled = true; draw() },
            forget = { p -> pins.forget(p.server, p.secretId); draw() },
            forgetAll = { pins.forgetAll(); draw() },
        ))
    }

    private fun servers(): SettingSection {
        val out = ArrayList<SettingItem>()
        val current = Servers.current(activity)?.id
        val servers = Servers.all(activity)
        if (servers.isEmpty()) out += SettingItem.Line("No server", "This phone is not paired with a server.", false)
        for (s in servers) {
            val isCurrent = s.id == current
            val line = listOfNotNull(
                if (isCurrent) "Open now" else null,
                if (s.username.isNotEmpty()) "Signed in as ${s.username}" else null,
                if (s.insecure) "Not a private connection (http)" else null,
                if (Push.available) (if (s.pushToken.isNotEmpty()) "Registered for notifications" else "Not registered for notifications yet") else null,
            ).joinToString("\n")
            out += SettingItem.Line(s.host, line, if (s.insecure) false else null, if (isCurrent) null else "Open", onRemove = {
                asking = question("Remove ${s.host}?", "This phone will be signed out of that server and will stop getting its notifications. To use it again you pair again.", "Remove server", danger = true, icon = "trash") { remove(s) }
            }) {
                Servers.setCurrent(activity, s.id)
                activity.startActivity(Intent(activity, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
                done()
            }
        }
        out += SettingItem.Button("Connect another server") { activity.startActivity(Intent(activity, PairActivity::class.java)) }
        return SettingSection("Servers", out)
    }

    /** Finding out why a notification did not arrive. */
    private fun check(): SettingSection? = if (!Push.available) null else SettingSection("Notification check", listOf(
        SettingItem.Line("Show a test notification", "Made on this phone, with no server involved. If this does not appear, the phone is hiding Crundi's notifications.", action = "Show") { Notifier.localTest(activity); draw() },
        SettingItem.Line("Register again", "Gives each paired server this phone's address and keys afresh.", action = "Register") {
            PushLog.add(activity, "Asked to register again")
            Push.registerAll(activity, force = true)
            activity.window.decorView.postDelayed({ draw() }, 2500)
        },
        SettingItem.Log(PushLog.lines(activity).takeLast(25).reversed()),
    ))

    fun draw() {
        sections = listOfNotNull(
            servers(), notifications(), urgent(), permissions(), voice(), secretPins(), check(),
            SettingSection("App", listOf(
                SettingItem.Line("Crundi ${BuildConfig.VERSION_NAME}", "Updates from ${Updater.WHERE}. Android ${Build.VERSION.RELEASE}, ${Build.MANUFACTURER} ${Build.MODEL}, ${BuildConfig.STORE} build.", action = "Updates") { Updater.open(activity) },
            )),
        )
    }

    private fun remove(s: Server) {
        val app = activity.applicationContext
        // Tell the server first, while there is still a login to tell it with.
        // If it cannot be reached the phone forgets it anyway; the owner can
        // still cut this device off from the server's side.
        Bg.run({
            runCatching { Api.authed(app, s.id, "POST", "/api/push/mobile/unregister") }
            runCatching { Api.authed(app, s.id, "POST", "/api/auth/logout") }
        }) {
            LiveCards.forget(app, s.id)
            Icons.forget(s.id)
            PageLogin.forget(app, s.id)
            UrgentAlerts.forget(app, s.id)
            BiometricPins.store(app).forgetServer(SavedPins.serverKey(s.baseUrl))
            AppGraph.forget(s.id)
            Servers.remove(app, s.id)
            if (Servers.all(app).isEmpty()) {
                activity.startActivity(Intent(activity, PairActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NEW_TASK))
                done()
            } else draw()
        }
    }
}

/** This phone as a page of Settings. */
@Composable
fun PhoneSettingsRoute() {
    val activity = LocalActivity.current as? ComponentActivity ?: return
    val nav = LocalNavigator.current
    // The launcher needs the page to redraw and the page the launcher: joined by this holder.
    val page = remember(activity) { arrayOfNulls<PhoneSettings>(1) }
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { page[0]?.draw() }
    val p = remember(activity) { PhoneSettings(activity, { launcher.launch(it) }, {}).also { page[0] = it; it.draw() } }
    PhoneSettingsPage(p) { nav.back() }
}

@Composable
internal fun PhoneSettingsPage(p: PhoneSettings, onBack: () -> Unit) {
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { p.draw() }
    AppSettingsScreen(p.sections, onBack)
    SettingsAsk(p.asking) { p.asking = null }
}
