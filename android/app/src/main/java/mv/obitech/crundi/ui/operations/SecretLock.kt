package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.launch
import mv.obitech.crundi.LocalPinKeeper
import mv.obitech.crundi.PinButtons
import mv.obitech.crundi.PinKeeper
import mv.obitech.crundi.SavedPins
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.model.Secret
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsSecretField
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/**
 * How a secret's lock is typed, re-locked and edited, as the web's
 * (app/vendor/crundi-secret-lock.js). A secret is locked with a passphrase
 * (any text, 8+ characters and not digits only, for every new or re-locked
 * secret) or, made before passphrases, a 6-digit PIN that still opens it.
 *
 * Capabilities (src/client-version.js): [CAP_PASSPHRASE] (the lock kind in
 * lists and requests; new secrets take a passphrase), [CAP_EDIT] (action
 * 'edit') and [CAP_UPGRADE] (needsUpgrade: after an old lock is accepted,
 * "set a passphrase" right there). An older server has 6-digit PINs only.
 * Pure parts here, for tests.
 */
object SecretLocks {
    const val CAP_PASSPHRASE = "secret-passphrase"
    const val CAP_EDIT = "secret-edit"
    const val CAP_UPGRADE = "secret-upgrade"

    const val MIN = 8
    const val MAX = 1024
    /** The server's rule for a new lock (src/secrets-store.js PASSPHRASE_RULE). */
    const val RULE = "At least 8 characters, and not only digits"
    /** Under a new lock: the rule, and that nobody can give it back. */
    const val RULE_DESC = "$RULE. It is never stored: lost, the secret can only be deleted and made again."
    const val PIN_DESC = "It is never stored: lost, the secret can only be deleted and made again."
    const val UPGRADE_PIN = "It uses an old 6-digit PIN. Set a passphrase in its place."
    const val UPGRADE_KDF = "It uses an older, weaker lock. Set a passphrase to seal it again; it may be the same one."

    fun passphrase(lock: String): Boolean = lock == "passphrase"

    /** May this be a NEW lock? */
    fun passphraseOk(t: String): Boolean = t.codePointCount(0, t.length) >= MIN && t.length <= MAX && t.any { !it.isDigit() }

    /** What is wrong with a new lock, and with the same typed again; null while nothing is typed there yet. */
    fun newLockProblem(a: String): String? = if (a.isEmpty() || passphraseOk(a)) null else "$RULE."
    fun againProblem(a: String, b: String): String? = if (b.isEmpty() || a == b) null else "The two do not match."
    fun newLockReady(a: String, b: String): Boolean = passphraseOk(a) && a == b

    /** Enough to send for this lock. */
    fun lockOk(lock: String, t: String): Boolean = if (passphrase(lock)) t.isNotEmpty() && t.length <= MAX else Regex("^\\d{6}$").matches(t)

    /** What the field keeps of what was typed: six digits for a PIN, the text for a passphrase. */
    fun filter(lock: String, typed: String): String = if (passphrase(lock)) typed.take(MAX) else typed.filter(Char::isDigit).take(6)

    fun placeholder(lock: String): String = if (passphrase(lock)) "Passphrase" else "PIN"
    fun noun(lock: String): String = if (passphrase(lock)) "passphrase" else "PIN"
    fun askText(lock: String): String = if (passphrase(lock)) "Enter the passphrase" else "Enter a 6-digit PIN"
    fun wrongText(lock: String): String = if (passphrase(lock)) "Wrong passphrase" else "Wrong PIN"
    fun askWords(lock: String, name: String): String = "Enter the ${noun(lock)} of $name."
    /** The tick that keeps a lock behind the fingerprint. */
    fun saveText(lock: String): String = "Save ${noun(lock)} for fingerprint"
    const val SAVE_NEW = "Save the new passphrase for fingerprint"
    fun upgradeText(lock: String): String = if (passphrase(lock)) UPGRADE_KDF else UPGRADE_PIN

    /** An older server answers an unknown action with these words: it has no edit. */
    fun unsupported(e: Throwable): String =
        if (e is ApiException && e.message.contains("Unknown secrets action")) ErrorWords.NOT_SUPPORTED else errorOrUnsupported(e)

    /** Offer the upgrade after a use: the server can, and this secret is on an old lock. */
    fun offerUpgrade(capabilities: Set<String>, needsUpgrade: Boolean): Boolean = CAP_UPGRADE in capabilities && needsUpgrade
}

/** A field for a secret's current lock: a 6-digit PIN (digits only) or a passphrase, hidden, with its eye. */
@Composable
fun LockField(
    value: String, onValue: (String) -> Unit, lock: String, modifier: Modifier = Modifier,
    placeholder: String = SecretLocks.placeholder(lock), error: String? = null, enabled: Boolean = true, focus: FocusRequester? = null, onDone: () -> Unit = {},
) = DsSecretField(
    value, { onValue(SecretLocks.filter(lock, it)) }, modifier.semantics { contentDescription = if (SecretLocks.passphrase(lock)) "Passphrase" else "6-digit PIN" },
    passphrase = SecretLocks.passphrase(lock), placeholder = placeholder, error = error, enabled = enabled, eye = true, focus = focus, onDone = onDone,
)

/** A new passphrase, typed twice; what is wrong with either is under it. */
@Composable
private fun NewLockFields(label: String, a: String, b: String, onA: (String) -> Unit, onB: (String) -> Unit, enabled: Boolean, onDone: () -> Unit = {}) {
    val wrong = SecretLocks.newLockProblem(a)
    val differs = SecretLocks.againProblem(a, b)
    SettingsField(label, SecretLocks.RULE_DESC, error = wrong) { LockField(a, onA, "passphrase", Modifier.fillMaxWidth(), placeholder = "", error = wrong, enabled = enabled) }
    SettingsField("The same again", error = differs) { LockField(b, onB, "passphrase", Modifier.fillMaxWidth(), placeholder = "", error = differs, enabled = enabled, onDone = onDone) }
}

/** A form's frame: the dialog itself, or where it stands for a picture ([still]). [typed]: Back asks before the words in it go. */
@Composable
internal fun SecretForm(
    title: String, ok: String, onOk: () -> Unit, onCancel: () -> Unit, busy: Boolean, error: String?, enabled: Boolean,
    intro: String? = null, cancel: String = "Cancel", okIcon: String? = null, still: Boolean = false, changes: DsLeave? = null, content: @Composable () -> Unit,
) {
    val send = { if (enabled && !busy) onOk() }
    if (still) DsDialogPanel(title, {}, closeButton = false) { SettingsFormBody(ok, send, onCancel, busy, error, enabled, intro, cancel, okIcon) { content() } }
    else SettingsForm(title, ok, send, onCancel, busy, error, enabled, intro, cancel, okIcon, changes) { content() }
}

// ─── Asking for a lock ───

/** What a lock is asked for: the secret, and the words of the question. */
data class LockAsk(val secret: Secret, val title: String, val ok: String)

/** What is typed in it. */
data class LockAskForm(val typed: String = "", val save: Boolean = false, val busy: Boolean = false, val error: String? = null)

private object LockDims { val Dot = DsDimens.S2; const val DIGITS = 6 }

/**
 * "Enter the PIN of NAME.": the field, for a PIN six dots that fill under it, the tick that keeps it behind the
 * fingerprint, and the answer, which is the fingerprint while one is saved and nothing is typed. Stateless.
 */
@Composable
fun LockAskForm(ask: LockAsk, f: LockAskForm, onForm: (LockAskForm) -> Unit, onOk: () -> Unit, onCancel: () -> Unit, saved: Boolean = false, canSave: Boolean = false, still: Boolean = false) {
    val lock = ask.secret.lock
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (!saved && !still) runCatching { focus.requestFocus() } }
    val finger = PinButtons.fingerprint(saved, f.typed)
    SecretForm(ask.title, ask.ok, onOk, onCancel, f.busy, null, finger || f.typed.isNotEmpty(), intro = SecretLocks.askWords(lock, ask.secret.name), okIcon = if (finger) "fingerprint" else null, still = still) {
        SettingsField(if (SecretLocks.passphrase(lock)) "Passphrase" else "6-digit PIN", error = f.error) {
            LockField(f.typed, { onForm(f.copy(typed = it, error = null)) }, lock, Modifier.fillMaxWidth(), placeholder = "", error = f.error, enabled = !f.busy, focus = focus, onDone = { if (f.typed.isNotEmpty() && !f.busy) onOk() })
        }
        if (!SecretLocks.passphrase(lock)) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S3, Alignment.CenterHorizontally)) {
            repeat(LockDims.DIGITS) { i -> Box(Modifier.size(LockDims.Dot).background(if (i < f.typed.length) DsColors.T1 else DsColors.Bg3, CircleShape)) }
        }
        if (canSave) DsCheckbox(f.save, { onForm(f.copy(save = it)) }, label = SecretLocks.saveText(lock), enabled = !f.busy)
    }
}

/**
 * The same, live: [run] with what was typed or what the fingerprint opened. A wrong one stays, with the server's words;
 * accepted, it closes, then [onAccepted] with the lock (the offer of a new one). A saved lock the server refuses is
 * forgotten.
 */
@Composable
fun LockAskDialog(api: CrundiClient, ask: LockAsk, run: suspend (String) -> Unit, onDone: () -> Unit, onAccepted: (String) -> Unit) {
    var f by remember(ask) { mutableStateOf(LockAskForm()) }
    val scope = rememberCoroutineScope()
    val keeper = LocalPinKeeper.current
    val server = remember(api) { SavedPins.serverKey(api.transport.baseUrl) }
    val say = rememberToast()
    val s = ask.secret
    fun send(lock: String, typed: Boolean) {
        f = f.copy(busy = true, error = null)
        scope.launch {
            try {
                run(lock)
                if (typed && f.save) keeper.save(server, s.id, s.name, lock) { _, why -> if (why != null) say(why) }
                f = LockAskForm()
                onDone(); onAccepted(lock)
            } catch (e: Exception) {
                if (!typed && e is ApiException && e.status in 200..499) keeper.forget(server, s.id)
                f = f.copy(busy = false, typed = "", error = errorText(e))
            }
        }
    }
    LockAskForm(
        ask, f, { f = it },
        onOk = {
            if (PinButtons.fingerprint(keeper.saved(server, s.id), f.typed)) keeper.unlock(server, s.id, s.name, onPin = { send(it, typed = false) }, onFail = { why -> if (why != null) f = f.copy(error = why) })
            else if (!SecretLocks.lockOk(s.lock, f.typed)) f = f.copy(error = SecretLocks.askText(s.lock))
            else send(f.typed, typed = true)
        },
        onCancel = { f = LockAskForm(); onDone() },
        saved = keeper.saved(server, s.id), canSave = keeper.on && !keeper.saved(server, s.id),
    )
}

// ─── A new lock for an old one ───

/** The upgrade prompt's state. */
data class UpgradeForm(val a: String = "", val b: String = "", val save: Boolean = false, val busy: Boolean = false, val error: String? = null)

/** "A new lock for NAME", offered once an old one was accepted: why, the new passphrase twice; Not now or Update. Stateless. */
@Composable
fun UpgradeLockForm(name: String, lock: String, f: UpgradeForm, onForm: (UpgradeForm) -> Unit, onUpdate: () -> Unit, onLater: () -> Unit, canSave: Boolean = false, still: Boolean = false) {
    val ready = SecretLocks.newLockReady(f.a, f.b)
    SecretForm("A new lock for " + name.ifEmpty { "this secret" }, "Update", onUpdate, onLater, f.busy, f.error, ready, intro = SecretLocks.upgradeText(lock), cancel = "Not now", still = still, changes = DsLeave.of(f.busy, listOfNotNull("" to f.a, "" to f.b, if (canSave) false to f.save else null))) {
        NewLockFields("New passphrase", f.a, f.b, { onForm(f.copy(a = it, error = null)) }, { onForm(f.copy(b = it, error = null)) }, !f.busy, onDone = { if (ready && !f.busy) onUpdate() })
        if (canSave) DsCheckbox(f.save, { onForm(f.copy(save = it)) }, label = SecretLocks.SAVE_NEW, enabled = !f.busy)
    }
}

/** What the phone does with a lock it saved behind the fingerprint, once the secret is re-locked. */
object SavedLockAfterRelock {
    /**
     * The old saved lock no longer opens the secret: forget it. Then, when
     * asked ([save], the option on), save the new one (the fingerprint
     * confirms, as the request card's "Save PIN for fingerprint").
     */
    fun apply(keeper: PinKeeper, server: String, secretId: String, name: String, newPin: String, save: Boolean, done: (String?) -> Unit = {}) {
        keeper.forget(server, secretId)
        if (save && keeper.on) keeper.save(server, secretId, name, newPin) { _, why -> done(why) } else done(null)
    }
}

/** A secret to offer the upgrade for, with the lock just accepted (memory only, for this step). */
data class PendingUpgrade(val secretId: String, val name: String, val lock: String, val pin: String)

/**
 * The upgrade prompt, live: re-locks with the lock just typed ([PendingUpgrade.pin]),
 * then forgets the old saved lock and saves the new one if ticked.
 * [onDone] with the new passphrase, or null for Not now.
 */
@Composable
fun UpgradeLockDialog(api: CrundiClient, up: PendingUpgrade, onDone: (String?) -> Unit) {
    var f by remember(up.secretId) { mutableStateOf(UpgradeForm()) }
    val scope = rememberCoroutineScope()
    val keeper = LocalPinKeeper.current
    val server = remember(api) { SavedPins.serverKey(api.transport.baseUrl) }
    val say = rememberToast()
    UpgradeLockForm(up.name, up.lock, f, { f = it }, onUpdate = {
        val np = f.a
        f = f.copy(busy = true, error = null)
        scope.launch {
            try {
                api.secrets.edit(up.secretId, up.pin, newPin = np)
                SavedLockAfterRelock.apply(keeper, server, up.secretId, up.name, np, f.save)
                say("Lock updated")
                f = UpgradeForm()
                onDone(np)
            } catch (e: Exception) { f = f.copy(busy = false, error = SecretLocks.unsupported(e)) }
        }
    }, onLater = { f = UpgradeForm(); onDone(null) }, canSave = keeper.on)
}

// ─── Editing one ───

/** The edit dialog's state. */
data class EditForm(
    val name: String = "", val description: String = "", val value: String = "",
    val relock: Boolean = false, val a: String = "", val b: String = "", val current: String = "",
    val save: Boolean = false, val busy: Boolean = false, val error: String? = null,
    /** The current lock's own: not one, or the server refused it. */
    val lockError: String? = null,
) {
    fun metaChanged(s: Secret) = name.trim() != s.name || description != s.description
    /** The lock is asked for only when the value or the lock changes. */
    fun needsLock() = relock || value.isNotEmpty()
    /** Every field asked for is there (Save is grey until then); [changed] says whether there is anything to send. */
    fun ready(): Boolean = name.isNotBlank() && (!relock || SecretLocks.newLockReady(a, b)) && (!needsLock() || current.isNotEmpty())
    fun changed(s: Secret): Boolean = needsLock() || metaChanged(s)

    companion object { fun of(s: Secret) = EditForm(name = s.name, description = s.description) }
}

/** Edit a secret: its name, value and description, a new passphrase, and its lock now for either of value and lock. Stateless. */
@Composable
fun EditSecretForm(s: Secret, f: EditForm, onForm: (EditForm) -> Unit, onSave: () -> Unit, onCancel: () -> Unit, canSave: Boolean = false, still: Boolean = false) {
    val pass = SecretLocks.passphrase(s.lock)
    SecretForm("Edit secret", "Save", onSave, onCancel, f.busy, f.error, f.ready(), still = still, changes = DsLeave.of(f.busy, listOfNotNull(s.name to f.name, s.description to f.description, "" to f.value, false to f.relock, if (f.relock) "" to f.a else null, if (f.relock) "" to f.b else null, if (f.needsLock()) "" to f.current else null))) {
        SecretNameField(f.name, { onForm(f.copy(name = it, error = null)) }, !f.busy)
        SettingsField("New value") { DsSecretField(f.value, { onForm(f.copy(value = it, error = null)) }, Modifier.fillMaxWidth(), passphrase = true, placeholder = "Leave empty to keep it", enabled = !f.busy, eye = true, lines = true) }
        SecretDescriptionField(f.description, { onForm(f.copy(description = it, error = null)) }, !f.busy)
        DsCheckbox(f.relock, { onForm(if (it) f.copy(relock = true) else f.copy(relock = false, a = "", b = "", save = false)) }, label = if (pass) "Change the passphrase" else "Replace the 6-digit PIN with a passphrase", enabled = !f.busy)
        if (f.relock) {
            NewLockFields("New passphrase", f.a, f.b, { onForm(f.copy(a = it, error = null)) }, { onForm(f.copy(b = it, error = null)) }, !f.busy)
            if (canSave) DsCheckbox(f.save, { onForm(f.copy(save = it)) }, label = SecretLocks.SAVE_NEW, enabled = !f.busy)
        }
        if (f.needsLock()) SettingsField(if (pass) "Its passphrase now" else "Its PIN now", error = f.lockError) {
            LockField(f.current, { onForm(f.copy(current = it, error = null, lockError = null)) }, s.lock, Modifier.fillMaxWidth(), placeholder = "", error = f.lockError, enabled = !f.busy, onDone = { if (f.ready() && !f.busy) onSave() })
        }
    }
}

@Composable
private fun SecretNameField(value: String, onChange: (String) -> Unit, enabled: Boolean, placeholder: String = "") =
    SettingsField("Name") { DsSmallField(value, onChange, Modifier.fillMaxWidth(), placeholder = placeholder, mono = true, enabled = enabled, height = dsFieldHeight(), keyboard = PlainKeys) }

@Composable
private fun SecretDescriptionField(value: String, onChange: (String) -> Unit, enabled: Boolean) =
    SettingsField("Description", "Claude searches names and descriptions") { DsTextArea(value, onChange, Modifier.fillMaxWidth(), panel = true, minLines = 2, enabled = enabled) }

/** The edit dialog, live. [onDone] with whether it was saved (the list reloads). */
@Composable
fun EditSecretDialog(api: CrundiClient, s: Secret, onDone: (saved: Boolean) -> Unit) {
    var f by remember(s.id) { mutableStateOf(EditForm.of(s)) }
    val scope = rememberCoroutineScope()
    val keeper = LocalPinKeeper.current
    val server = remember(api) { SavedPins.serverKey(api.transport.baseUrl) }
    val say = rememberToast()
    EditSecretForm(s, f, { f = it }, onSave = save@{
        val form = f
        if (!form.changed(s)) { f = EditForm(); onDone(false); return@save }
        if (form.needsLock() && !SecretLocks.lockOk(s.lock, form.current)) { f = f.copy(lockError = SecretLocks.askText(s.lock)); return@save }
        f = f.copy(busy = true, error = null, lockError = null)
        scope.launch {
            try {
                val meta = form.metaChanged(s)
                if (!form.needsLock()) api.secrets.rename(s.id, form.name.trim(), form.description)
                else api.secrets.edit(
                    s.id, form.current, newPin = form.a.takeIf { form.relock }, value = form.value.ifEmpty { null },
                    name = if (meta) form.name.trim() else null, description = if (meta) form.description else null,
                )
                // A new lock: the one saved behind the fingerprint is no use now.
                if (form.relock) SavedLockAfterRelock.apply(keeper, server, s.id, form.name.trim().ifEmpty { s.name }, form.a, form.save)
                say("Secret saved")
                f = EditForm()
                onDone(true)
            } catch (e: Exception) {
                val why = SecretLocks.unsupported(e)
                f = if (form.needsLock() && why.startsWith("Incorrect")) f.copy(busy = false, current = "", lockError = why) else f.copy(busy = false, error = why)
            }
        }
    }, onCancel = { f = EditForm(); onDone(false) }, canSave = keeper.on)
}

// ─── Adding one ───

data class AddForm(
    val name: String = "", val value: String = "", val description: String = "", val lock: String = "", val again: String = "",
    val busy: Boolean = false, val error: String? = null, val lockError: String? = null,
) {
    fun ready(passphrase: Boolean): Boolean = name.isNotBlank() && value.isNotBlank() && if (passphrase) SecretLocks.newLockReady(lock, again) else lock.isNotEmpty()
}

/** "Add a secret": what it is called, the value, what it is for, and its lock: a passphrase twice, or on an older server a 6-digit PIN. Stateless. */
@Composable
fun AddSecretForm(f: AddForm, onForm: (AddForm) -> Unit, onAdd: () -> Unit, onCancel: () -> Unit, passphrase: Boolean, still: Boolean = false) {
    SecretForm("Add a secret", "Add", onAdd, onCancel, f.busy, f.error, f.ready(passphrase), still = still, changes = DsLeave.of(f.busy, listOfNotNull("" to f.name, "" to f.value, "" to f.description, "" to f.lock, if (passphrase) "" to f.again else null))) {
        SecretNameField(f.name, { onForm(f.copy(name = it, error = null)) }, !f.busy, "AWS access key")
        SettingsField("Value") { DsSecretField(f.value, { onForm(f.copy(value = it, error = null)) }, Modifier.fillMaxWidth(), passphrase = true, enabled = !f.busy, eye = true, lines = true) }
        SecretDescriptionField(f.description, { onForm(f.copy(description = it, error = null)) }, !f.busy)
        val send = { if (f.ready(passphrase) && !f.busy) onAdd() }
        if (passphrase) NewLockFields("Passphrase", f.lock, f.again, { onForm(f.copy(lock = it, error = null)) }, { onForm(f.copy(again = it, error = null)) }, !f.busy, onDone = send)
        else SettingsField("6-digit PIN", SecretLocks.PIN_DESC, error = f.lockError) {
            LockField(f.lock, { onForm(f.copy(lock = it, error = null, lockError = null)) }, "pin", Modifier.fillMaxWidth(), placeholder = "", error = f.lockError, enabled = !f.busy, onDone = send)
        }
    }
}

/** The same, live; it stays, with what was typed, when the server says no. */
@Composable
fun AddSecretDialog(api: CrundiClient, passphrase: Boolean, onDone: (added: Boolean) -> Unit) {
    var f by remember { mutableStateOf(AddForm()) }
    val scope = rememberCoroutineScope()
    val say = rememberToast()
    AddSecretForm(f, { f = it }, onAdd = add@{
        if (!passphrase && !SecretLocks.lockOk("pin", f.lock)) { f = f.copy(lockError = SecretLocks.askText("pin")); return@add }
        f = f.copy(busy = true, error = null)
        scope.launch {
            try { api.secrets.add(f.name.trim(), f.value, f.lock, f.description); say("Secret added"); f = AddForm(); onDone(true) }
            catch (e: Exception) { f = f.copy(busy = false, error = errorText(e)) }
        }
    }, onCancel = { f = AddForm(); onDone(false) }, passphrase = passphrase)
}
