package mv.obitech.crundi.voice

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import mv.obitech.crundi.api.KidApi
import mv.obitech.crundi.api.KidStatus
import mv.obitech.crundi.api.PcAutoLock
import mv.obitech.crundi.api.PcLock
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsSecretField
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.operations.Actions
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.NotLoaded
import mv.obitech.crundi.ui.operations.SettingsCard
import mv.obitech.crundi.ui.operations.SettingsColumn
import mv.obitech.crundi.ui.operations.SettingsField
import mv.obitech.crundi.ui.operations.SettingsForm
import mv.obitech.crundi.ui.operations.SettingsLoaded
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.operations.SettingsPageFrame
import mv.obitech.crundi.ui.operations.SettingsPart
import mv.obitech.crundi.ui.operations.SettingsPickRow
import mv.obitech.crundi.ui.operations.SettingsWhen
import mv.obitech.crundi.ui.operations.rememberActions
import mv.obitech.crundi.ui.operations.withNow
import mv.obitech.crundi.ui.shell.LocalAppServices

/*
 * Access › PIN and PC lock (build spec 7c, 2.3; the web's crundi-settings-cru.js). One PIN for both: it opens the PC
 * lock and ends kid mode. It asks only /api/voice/kid (what the list already knows) and /api/lock, and sends only
 * POST /api/voice/kid/pin and /api/lock/start, /end and /auto.
 */

data class PinPageState(
    val status: Load<KidStatus> = Load.Loading,
    /** The PC lock (capability "pc-lock"); null: a server without it, and only the PIN shows. */
    val lock: PcLock? = null,
    /** Why the lock could not be read, on a server that has it. */
    val lockError: String? = null,
    /** "pin", "lock" or "auto". */
    val busy: String? = null,
    val note: Actions.Note? = null,
)

@Immutable
class PinEvents(
    /** Set or change the PIN; the second is what to do once it is saved. */
    val onSetPin: (String, () -> Unit) -> Unit = { _, _ -> },
    /** Lock the PC: "visible" or "full". */
    val onLock: (String) -> Unit = {},
    val onUnlock: () -> Unit = {},
    val onAuto: (PcAutoLock) -> Unit = {},
    val onRetry: () -> Unit = {},
    val onCloseNote: () -> Unit = {},
    val onBack: () -> Unit = {},
)

@Composable
fun PinPageRoute() {
    val app = LocalAppServices.current
    val nav = LocalNavigator.current
    val kid = app.api.kid
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val hasLock = KidApi.LOCK in shell.capabilities
    val actions = rememberActions()
    var s by remember { mutableStateOf(PinPageState()) }
    var seq by remember { mutableIntStateOf(0) }
    LaunchedEffect(seq, hasLock) {
        var why: String? = null
        val lock = if (hasLock) try { kid.lock() } catch (e: CancellationException) { throw e } catch (e: Exception) { why = errorOrUnsupported(e); null } else null
        // Each as it comes: the PC locked while the other is still on its way stays locked here.
        s = s.copy(lock = lock, lockError = why)
        val status = try { kid.status()?.let { Load.Ready(it) } ?: Load.Failed(ErrorWords.NOT_SUPPORTED) }
        catch (e: CancellationException) { throw e } catch (e: Exception) { Load.Failed(errorOrUnsupported(e)) }
        s = s.copy(status = status)
    }
    // The PC locked or unlocked anywhere, or kid mode switched.
    LaunchedEffect(kid, hasLock) {
        app.api.events.changes("voice-kid", "pc-lock").collect { ev ->
            if (ev.name == "voice-kid") KidStatus.of(ev.data)?.let { s = s.copy(status = Load.Ready(it)) } ?: seq++
            else if (hasLock) PcLock.of(ev.data)?.let { s = s.copy(lock = it.copy(auto = it.auto ?: s.lock?.auto)) } ?: seq++
        }
    }
    fun lock(key: String, call: suspend () -> PcLock) = actions.run(key) { val got = call(); s = s.copy(lock = got.copy(auto = got.auto ?: s.lock?.auto)) }
    PinPageScreen(
        s.copy(busy = actions.busy, note = actions.note),
        PinEvents(
            onSetPin = { pin, done ->
                actions.run("pin", "PIN saved", after = done) {
                    kid.setPin(pin)
                    s = s.copy(status = Load.Ready((s.status.valueOrNull ?: KidStatus()).copy(pinSet = true)), lock = s.lock?.copy(pinSet = true))
                }
            },
            onLock = { mode -> lock("lock") { kid.lockStart(mode) } },
            onUnlock = { lock("lock") { kid.lockEnd() } },
            onAuto = { a -> lock("auto") { kid.lockAuto(a) } },
            onRetry = { s = s.copy(status = Load.Loading); seq++ },
            onCloseNote = actions::clear,
            onBack = { nav.back() },
        ),
    )
}

private val LOCK_MODES = listOf("visible" to "Screen visible", "full" to "Full")

/** An auto lock time: "5 min", "1 hour". */
fun autoMinutesLabel(m: Int): String = if (m >= 60 && m % 60 == 0) "${m / 60} hour" + (if (m == 60) "" else "s") else "$m min"

/** The PC lock's line under its name: "Locked since 14:02, screen visible" where the server says since when. */
fun lockLine(lock: PcLock, pinSet: Boolean, now: Long = System.currentTimeMillis(), zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): String = when {
    !pinSet && !lock.on -> "Set a PIN first"
    !lock.on -> "Unlocked"
    else -> "Locked" + (SettingsWhen.at(lock.since, now, zone).takeIf { it.isNotEmpty() }?.let { " since $it" } ?: "") + (if (lock.mode == "visible") ", screen visible" else "")
}

/** [form]: the PIN's form open at first, with that in it (pictures). */
@Composable
fun PinPageScreen(s: PinPageState, ev: PinEvents = PinEvents(), form: String? = null) {
    var open by remember { mutableStateOf(form) }
    SettingsPageFrame(SettingsPage.Pin, s.note.takeIf { open == null || it?.error == false }, ev.onCloseNote, ev.onBack) {
        SettingsLoaded(s.status, "the PIN", ev.onRetry, SettingsPage.Pin.icon) { k ->
            val set = s.lock?.pinSet == true || k.pinSet
            SettingsColumn {
                SettingsCard {
                    DsSettingRow("PIN", desc = if (k.on) "Kid mode is on: end it to change the PIN" else "Opens the PC lock and ends kid mode", value = if (set) "Set" else "Not set", enabled = !k.on) {
                        DsButton(if (set) "Change" else "Set", { ev.onCloseNote(); open = "" })
                    }
                }
                s.lock?.let { LockPart(it, set, s.busy, ev) }
                if (s.lock == null && s.lockError != null) NotLoaded("the PC lock", s.lockError, "lock", ev.onRetry, fill = false)
            }
            open?.let { first -> PinForm(set, first, s.busy == "pin", s.note?.takeIf { it.error }?.text, { ev.onSetPin(it) { open = null } }, { open = null; ev.onCloseNote() }) }
        }
    }
}

@Composable
private fun LockPart(lock: PcLock, set: Boolean, busy: String?, ev: PinEvents) = SettingsPart(
    note = "On the PC: Ctrl + Shift + L locks it with the screen visible, Super + Shift + L in full. There only the PIN opens it; from here or the web you can unlock it at once. Hey Cru still works while it is locked.",
) {
    var menu by remember { mutableStateOf(false) }
    SettingsCard {
        DsSettingRow("PC lock", desc = lockLine(lock, set), enabled = set || lock.on) {
            Box {
                DsButton(if (lock.on) "Unlock" else "Lock now", { if (lock.on) ev.onUnlock() else menu = true }, busy = busy == "lock")
                DsActionMenu(
                    menu, { menu = false },
                    listOf(
                        DsActItem("Screen visible", "eye", description = "What is on it stays in view, and nothing can be pressed.") { ev.onLock("visible") },
                        DsActItem("Full", "lock", description = "Only the lock screen shows.") { ev.onLock("full") },
                    ),
                    title = "Lock now", alignEnd = true,
                )
            }
        }
        lock.auto?.let { a ->
            DsSettingSwitch("Auto lock", a.on, { ev.onAuto(a.copy(on = it)) }, desc = "With no key or mouse used on the PC, and when the PC itself locks.", enabled = set && busy != "auto")
            if (a.on && set) {
                SettingsPickRow("After", a.minutes.toString(), withNow(lock.autoMinutes, a.minutes).map { it.toString() to autoMinutesLabel(it) }, { ev.onAuto(a.copy(minutes = it.toInt())) }, inset = true)
                SettingsPickRow("As", a.mode, LOCK_MODES, { ev.onAuto(a.copy(mode = it)) }, inset = true)
            }
        }
    }
}

@Composable
private fun PinForm(set: Boolean, first: String, busy: Boolean, error: String?, onSave: (String) -> Unit, onCancel: () -> Unit) {
    var pin by remember { mutableStateOf(first) }
    val ok = KidApi.PIN.matches(pin)
    SettingsForm(if (set) "Change the PIN" else "Set a PIN", if (set) "Change" else "Set", { if (ok) onSave(pin) }, onCancel, busy, error, enabled = ok) {
        SettingsField(if (set) "New PIN" else "PIN", desc = "4 to 8 digits. Five wrong tries lock it for a minute, then longer.") {
            DsSecretField(pin, { t -> pin = t.filter { it.isDigit() }.take(8) }, Modifier.fillMaxWidth(), eye = true, onDone = { if (ok) onSave(pin) })
        }
    }
}
