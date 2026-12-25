package mv.obitech.crundi.ui.operations

import android.os.SystemClock
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextAlign
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.PairCode
import mv.obitech.crundi.api.PhoneApi
import mv.obitech.crundi.api.PushStatus
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.DsSecretField
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/* Access › Phone app, as the web's: another phone connected by a picture it scans, and the key notifications go through. */

data class PhonePageState(val push: Load<PushStatus> = Load.Loading, val busy: String? = null, val note: Actions.Note? = null)

class PhonePageEvents(
    val onConnect: () -> Unit = {}, val onKey: suspend (String) -> Unit = {}, val onTest: () -> Unit = {}, val onRemoveKey: () -> Unit = {}, val onRelay: suspend (String) -> Unit = {},
    val onRetry: () -> Unit = {}, val onCloseNote: () -> Unit = {}, val onBack: () -> Unit = {},
)

@Composable
fun PhonePageRoute() {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val actions = rememberActions()
    val push = rememberLoad(what = "phone notifications") { api.phone.push() }
    var connect by remember { mutableStateOf(false) }
    val toast = rememberToast()
    PhonePageScreen(
        PhonePageState(push.value, actions.busy, actions.note),
        PhonePageEvents(
            onConnect = { connect = true },
            onKey = { key ->
                val r = api.phone.setKey(key)
                actions.note = if (r.accepted) Actions.Note("Push key saved" + (if (r.label.isNotEmpty()) " (${r.label})" else ""), false) else Actions.Note(r.error.ifEmpty { "Saved, but the relay did not take it" }, true)
                push.reload()
            },
            onTest = { actions.run("test", after = push::reload) { val r = api.phone.test(); actions.note = Actions.Note(if (r.sent) "Test sent" else r.note.ifEmpty { "The key is good" }, false) } },
            onRemoveKey = { actions.run("remove", "Push key removed", push::reload) { api.phone.removeKey() } },
            onRelay = { url ->
                val r = api.phone.setRelay(url)
                actions.note = if (r.reachable) Actions.Note("Relay changed", false) else Actions.Note(r.error.ifEmpty { "Saved, but that relay did not answer" }, true)
                push.reload()
            },
            onRetry = push::reload, onCloseNote = actions::clear, onBack = { nav.back() },
        ),
    )
    if (connect) ConnectPhone(api.phone, onPaired = { name -> connect = false; toast("$name connected"); push.reload() }) { connect = false }
}

/** [form]: a form open at first ("key", "relay"), for pictures. */
@Composable
fun PhonePageScreen(state: PhonePageState, ev: PhonePageEvents = PhonePageEvents(), form: String? = null) {
    var ask by remember { mutableStateOf<SettingsQuestion?>(null) }
    var open by remember { mutableStateOf(form) }
    SettingsPageFrame(SettingsPage.Phone, state.note, ev.onCloseNote, ev.onBack) {
        SettingsColumn {
            SettingsCard {
                DsSettingRow("Connect a phone", desc = "The Crundi app scans a picture: no password is typed on the phone.") { DsButton("Connect", ev.onConnect) }
            }
            when (val l = state.push) {
                Load.Loading -> Unit
                is Load.Failed -> NotLoaded("phone notifications", l.message, null, ev.onRetry, fill = false)
                is Load.Ready -> Push(l.value, state, ev, onOpen = { open = it }, onAsk = { ask = it })
            }
        }
    }
    SettingsAsk(ask) { ask = null }
    val s = state.push.valueOrNull ?: return
    when (open) {
        "key" -> KeyForm(s, ev.onKey) { open = null }
        "relay" -> RelayForm(s, ev.onRelay) { open = null }
    }
}

@Composable
private fun Push(s: PushStatus, state: PhonePageState, ev: PhonePageEvents, onOpen: (String) -> Unit, onAsk: (SettingsQuestion) -> Unit) {
    if (s.lastError.isNotEmpty()) DsAlertLine(DsAlertTone.Warn, s.lastError)
    SettingsPart("Notifications on the phone", if (s.hasKey) null else "They reach the app through a relay, which needs a key for this server. " + s.keyHelp) {
        SettingsCard {
            val n = s.devices.size
            DsSettingRow("Push key", desc = if (!s.hasKey) "Not set" else s.keyHint + ", " + (if (n > 0) "$n phone${if (n == 1) "" else "s"} registered" else "no phone registered yet"), controlW = DsPageDimens.SetControlW) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    if (s.hasKey) DsButton("Test", ev.onTest, small = true, busy = state.busy == "test")
                    DsButton(if (s.hasKey) "Change" else "Set", { onOpen("key") }, small = true)
                    if (s.hasKey) DsIconButton("trash", "Remove the push key", {
                        onAsk(question("Remove the push key?", "Phones stop getting notifications from this server.", "Remove", danger = true, icon = "trash", onYes = ev.onRemoveKey))
                    }, row = true)
                }
            }
            DsSettingRow("Relay", value = s.relayUrl.removePrefix("https://").removePrefix("http://") + if (s.customRelay) ", your own" else "", onClick = { onOpen("relay") })
        }
        val c = s.contact
        if (!s.hasKey && c != null && c.url.isNotEmpty()) SettingsLink(if (c.telegram.isNotEmpty()) "Message @${c.telegram}" else "Ask for a key", c.url)
    }
}

@Composable
private fun KeyForm(s: PushStatus, onSave: suspend (String) -> Unit, onCancel: () -> Unit) {
    val send = rememberFormSend()
    var key by remember { mutableStateOf("") }
    SettingsForm("Push key", "Save", { send.go(onCancel) { onSave(key.trim()) } }, onCancel, send.busy, send.error, enabled = key.isNotBlank()) {
        SettingsField("Key") { DsSecretField(key, { key = it }, Modifier.fillMaxWidth(), passphrase = true, eye = true, placeholder = if (s.hasKey) "Paste a new key to replace it" else "Paste the key") }
    }
}

@Composable
private fun RelayForm(s: PushStatus, onSave: suspend (String) -> Unit, onCancel: () -> Unit) {
    val send = rememberFormSend()
    var url by remember { mutableStateOf(if (s.customRelay) s.relayUrl else "") }
    SettingsForm(
        "Relay", "Use this relay", { send.go(onCancel) { onSave(url.trim()) } }, onCancel, send.busy, send.error,
        intro = "Only for your own build of the app with its own relay: the published app works with the published relay and no other. Changing it removes the key.",
    ) {
        SettingsField("Address", if (s.customRelay) "Empty: the published relay." else null) {
            DsSmallField(url, { url = it }, Modifier.fillMaxWidth(), placeholder = "https://your-relay.example", mono = true, height = dsFieldHeight(), keyboard = PlainKeys)
        }
    }
}

/** Where a pairing stands: getting the code, on show with [left] seconds to go, or over ([said]). */
data class PairShow(val code: PairCode? = null, val left: Int = 0, val said: String = "")

/** A code on show until a phone takes it. Closed before that, the code is taken back: nobody watches it any more. */
@Composable
private fun ConnectPhone(api: PhoneApi, onPaired: (String) -> Unit, onClose: () -> Unit) {
    var show by remember { mutableStateOf(PairShow()) }
    var round by remember { mutableIntStateOf(0) }
    val ctx = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val toast = rememberToast()
    LaunchedEffect(round) {
        show = PairShow()
        val code = try { api.pairStart() } catch (e: ApiException) { show = PairShow(said = errorOrUnsupported(e)); return@LaunchedEffect }
        var taken = false
        try {
            show = PairShow(code, code.expiresIn)
            val until = SystemClock.elapsedRealtime() + code.expiresIn * 1000L
            // Behind another app nothing counts and nothing asks; back in front, it goes on from the clock.
            val over = CompletableDeferred<Unit>()
            val watch = launch { owner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
                var ticks = 0
                while (!taken) {
                    delay(500); ticks++
                    val left = ((until - SystemClock.elapsedRealtime() + 999) / 1000).toInt().coerceAtLeast(0)
                    if (left != show.left) show = show.copy(left = left)
                    if (left > 0 && ticks % 3 != 0) continue
                    val s = try { api.pairStatus(code.code) } catch (_: ApiException) { null }
                    if (s?.state == "paired") { taken = true; onPaired(s.device?.name?.takeIf { it.isNotEmpty() } ?: "Phone") }
                    else if (s?.state == "expired" || left == 0) { taken = true; show = PairShow(said = "That code ran out before a phone used it.") }
                }
                over.complete(Unit)
            } }
            over.await()
            watch.cancel()
        } finally {
            if (!taken) withContext(NonCancellable) { runCatching { api.pairCancel(code.code) } }
        }
    }
    DsDialog(onClose, "Connect a phone") { ConnectPhoneBody(show, { copySecret(ctx, it); toast("Link copied. Paste it in the app.") }) { round++ } }
}

/** The dialog's inside (also what pictures draw). */
@Composable
fun ConnectPhoneBody(show: PairShow, onCopy: (String) -> Unit = {}, onAgain: () -> Unit = {}) = Column(
    Modifier.fillMaxWidth().padding(DsDimens.S2), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S3),
) {
    val c = show.code
    when {
        c != null -> {
            QrCode(c.link.ifEmpty { c.code }, description = "Pairing code")
            Text("Open the Crundi app on the other phone and point it here.", style = DsType.Desc, textAlign = TextAlign.Center)
            Text((if (c.insecure) "This server is not using https. " else "") + "The code runs out in " + show.left / 60 + ":" + (show.left % 60).toString().padStart(2, '0'), style = DsType.Meta, textAlign = TextAlign.Center)
            // For a phone that shows this page itself: it cannot be pointed at its own screen.
            if (c.link.isNotEmpty()) DsButton("Copy the pairing link instead", { onCopy(c.link) }, small = true, icon = "copy")
        }
        show.said.isEmpty() -> Box(Modifier.size(DsPageDimens.OutMaxH / 2), contentAlignment = Alignment.Center) { DsSpinner() }
        else -> {
            DsIcon("clock", tint = DsColors.T3)
            Text(show.said, style = DsType.Desc, textAlign = TextAlign.Center)
            DsButton("New code", onAgain)
        }
    }
}
