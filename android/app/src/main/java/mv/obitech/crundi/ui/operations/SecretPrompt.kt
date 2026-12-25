package mv.obitech.crundi.ui.operations

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import mv.obitech.crundi.LocalPinKeeper
import mv.obitech.crundi.PinButtons
import mv.obitech.crundi.SavedPins
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.ChatSecretGrant
import mv.obitech.crundi.api.model.SecretRequest
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.ui.chats.ChatSecretPreauth
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsFootShare
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.dsEdge
import mv.obitech.crundi.ui.ds.dsFloatShadow
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/** The answer being given: which card, what is typed in it and ticked on it. */
data class SecretPromptState(
    /** The card whose lock field is open; null (or one that is gone): the first. */
    val armed: String? = null, val pin: String = "", val error: String? = null, val busy: String? = null,
    /** "Allow for this chat" ticked on the open card ('chat-secret-preauth'), and for how long (a preset key). */
    val allow: Boolean = false, val allowFor: String = "1h",
    /** "Save it for fingerprint" ticked on the open card (BiometricPins): kept once the lock is accepted. */
    val save: Boolean = false,
    /** The card was opened by a press on its Allow: its field takes the keyboard. The first one, open by itself, does not. */
    val byHand: Boolean = false,
)

/** What waits and what its cards can do: the same in the tab, floating over the others, and over a chat by itself. */
class SecretPromptUi(
    val requests: List<SecretRequest>,
    val state: SecretPromptState = SecretPromptState(),
    /** Who asks, in words: the chat and its project. */
    val who: (SecretRequest) -> String = { it.project },
    /** Whether a card offers "Allow for this chat" (a run request from a chat, on a server that offers it). */
    val canAllow: (SecretRequest) -> Boolean = { false },
    /** Its lock is saved behind the fingerprint (BiometricPins). */
    val savedPin: (SecretRequest) -> Boolean = { false },
    /** Whether a card offers to save it (the option on, not saved yet). */
    val canSave: (SecretRequest) -> Boolean = { false },
    /** Allow on a card whose field is not open: open it. */
    val onArm: (SecretRequest) -> Unit = {},
    val onPin: (String) -> Unit = {},
    val onAllow: (Boolean) -> Unit = {},
    val onAllowFor: (String) -> Unit = {},
    val onSave: (Boolean) -> Unit = {},
    val onUnlock: (SecretRequest) -> Unit = {},
    val onFingerprint: (SecretRequest) -> Unit = {},
    val onDeny: (SecretRequest) -> Unit = {},
) {
    /** The card ready to be answered: typing its PIN and Done is the answer. */
    val armed: String? get() = requests.firstOrNull { it.id == state.armed }?.id ?: requests.firstOrNull()?.id
}

/** The request cards' sizes (the web's cc-req, sec-dock and #cp-ask). */
private object SecretDims {
    val Icon = 14.dp
    val CommandMaxH = 140.dp
    val ForHowLongW = 164.dp
    val DockW = 380.dp
    const val DOCK_PHONE_H = 0.7f
    const val CHAT_H = 0.6f
}

/**
 * What waits, over every tab but Secrets itself (the web's sec-dock): at the bottom end, 380 wide; on the phone as wide
 * as the screen and, with [overNav], over the bottom bar. Stateless.
 */
@Composable
fun SecretPromptDock(ui: SecretPromptUi, modifier: Modifier = Modifier, overNav: Boolean = false) = DsTheme {
    if (ui.requests.isEmpty()) return@DsTheme
    val phone = dsPhone()
    BoxWithConstraints(modifier.fillMaxSize().navigationBarsPadding(), contentAlignment = if (phone) Alignment.BottomCenter else Alignment.BottomEnd) {
        val side = if (phone) DsDimens.S3 else DsDimens.S4
        Column(
            Modifier.padding(start = side, end = side, top = side, bottom = if (overNav) DsDimens.BottomNav + DsDimens.S2 else side)
                .then(if (phone) Modifier.fillMaxWidth().heightIn(max = maxHeight * SecretDims.DOCK_PHONE_H) else Modifier.width(SecretDims.DockW))
                .dsFloatShadow(DsDimens.RCard).clip(DsDimens.ShapeCard).verticalScroll(rememberScrollState())
                .semantics { contentDescription = "Secrets Claude asks for"; liveRegion = LiveRegionMode.Polite },
            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) { for (r in ui.requests) key(r.id) { SecretRequestCard(r, ui, framed = true) } }
    }
}

/** The same at the top of a chat by itself (a bubble; the web's #cp-ask): it moves the chat down, and cannot be missed. */
@Composable
fun SecretPromptStrip(ui: SecretPromptUi, modifier: Modifier = Modifier) = DsTheme {
    if (ui.requests.isEmpty()) return@DsTheme
    BoxWithConstraints(modifier.fillMaxWidth()) {
        Column(
            Modifier.fillMaxWidth().heightIn(max = maxHeight * SecretDims.CHAT_H).background(DsColors.Bg1).dsEdge(top = false).verticalScroll(rememberScrollState()).padding(DsDimens.S2)
                .semantics { liveRegion = LiveRegionMode.Assertive },
            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) { for (r in ui.requests) key(r.id) { SecretRequestCard(r, ui, framed = true) } }
    }
}

/**
 * One request (the web's cc-req): what for and with which secret, who asks, why, the command or the warning; on the
 * card that is [SecretPromptUi.armed] "Allow for this chat" and the lock's field; Reject and Allow. With a saved lock
 * and nothing typed Allow is the fingerprint. [framed]: a card by itself; else a row of the tab's card.
 */
@Composable
fun SecretRequestCard(r: SecretRequest, ui: SecretPromptUi, framed: Boolean = false) {
    val s = ui.state
    val run = r.kind == "run"
    val armed = ui.armed == r.id
    val busy = s.busy == r.id
    val phone = dsPhone()
    val focus = remember { FocusRequester() }
    LaunchedEffect(armed, s.byHand) { if (armed && s.byHand) runCatching { focus.requestFocus() } }
    val answer = { if (!armed) ui.onArm(r) else ui.onUnlock(r) }
    Column(
        Modifier.fillMaxWidth().then(if (framed) Modifier.background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard) else Modifier)
            .padding(DsDimens.S3).testTag("secret-request-" + r.id),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsIcon("key", size = SecretDims.Icon, tint = DsColors.Warn, modifier = Modifier.padding(top = DsDimens.S05))
            Text(
                buildAnnotatedString {
                    append(if (run) "Run a command with " else "Read ")
                    withStyle(SpanStyle(fontFamily = DsType.Mono)) { append(r.secretName) }
                },
                style = DsType.Label, modifier = Modifier.weight(1f),
            )
        }
        ui.who(r).takeIf { it.isNotEmpty() }?.let { Text(it, style = DsType.Desc) }
        if (r.reason.isNotEmpty()) Text(r.reason, style = DsType.Control)
        if (run) {
            // The command is the decision: whole, wrapped, scrolling in its own box when long.
            DsOutputBox(r.command, Modifier.semantics { contentDescription = "The command" }, maxHeight = SecretDims.CommandMaxH, follow = false, copy = false)
            Text("It has the value as $" + r.envName.ifEmpty { "SECRET" } + ". Claude does not see it.", style = DsType.Desc)
        } else Text("Claude will be able to read this value.", style = DsType.Desc.copy(color = DsColors.Warn))
        if (armed && ui.canAllow(r)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsCheckbox(s.allow, ui.onAllow, Modifier.weight(1f), label = "Allow for this chat", enabled = !busy)
                DsSelect(s.allowFor, ChatSecretGrant.PRESETS.map { DsOption(it.first, it.second) }, ui.onAllowFor, Modifier.width(SecretDims.ForHowLongW), label = "For how long", small = true, enabled = s.allow && !busy)
            }
            if (s.allow) Text(ChatSecretPreauth.ALLOW_HINT, style = DsType.Desc)
        }
        if (armed && ui.canSave(r)) DsCheckbox(s.save, ui.onSave, label = SecretLocks.saveText(r.lock), enabled = !busy)
        val fingerprint = PinButtons.fingerprint(ui.savedPin(r), if (armed) s.pin else "")
        val field: @Composable (Modifier) -> Unit = { m -> LockField(s.pin, ui.onPin, r.lock, m, error = s.error, enabled = !busy, focus = focus, onDone = answer) }
        val buttons: @Composable (Modifier) -> Unit = { m ->
            DsButton("Reject", { ui.onDeny(r) }, m, enabled = !busy)
            if (fingerprint) FingerprintAllow({ ui.onFingerprint(r) }, m, enabled = !busy)
            else DsButton("Allow", answer, m, variant = DsButtonVariant.Primary, enabled = !busy)
        }
        if (phone) {
            if (armed) field(Modifier.fillMaxWidth())
            DsFootShare(Modifier.fillMaxWidth()) { buttons(Modifier.heightIn(min = DsDimens.HField)) }
        } else Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
            if (armed) field(Modifier.weight(1f))
            buttons(Modifier)
        }
        if (armed) s.error?.let { Text(it, style = DsType.Meta.copy(color = DsColors.Bad), modifier = Modifier.semantics { liveRegion = LiveRegionMode.Assertive }) }
    }
}

/** Allow by the fingerprint, in Allow's place while a saved lock can answer and nothing is typed (BiometricPins). */
@Composable
private fun FingerprintAllow(onClick: () -> Unit, modifier: Modifier, enabled: Boolean) =
    DsButton("Allow", onClick, modifier.testTag("pin-fingerprint"), variant = DsButtonVariant.Primary, icon = "fingerprint", enabled = enabled, hint = "Use your fingerprint")

/** Which requests a screen shows. */
object SecretPrompts {
    /**
     * A chat by itself (a bubble, ChatActivity) shows the requests that chat
     * made, and ones no chat is named for from its project (or from none),
     * as the compact chat page does (crundi-chat-page.js loadAsks).
     */
    fun forChat(requests: List<SecretRequest>, chatId: String, project: String): List<SecretRequest> =
        requests.filter { r -> if (r.sessionId.isNotEmpty()) r.sessionId == chatId else (r.project.isEmpty() || project.isEmpty() || r.project == project) }

    /**
     * The live list, with what was fetched on opening: the live list is empty
     * until the event stream has connected, and a request already waiting
     * must show at once. The fetch is made again each time the live list
     * changes, so an answered request does not linger.
     */
    fun merge(live: List<SecretRequest>, fetched: List<SecretRequest>?): List<SecretRequest> =
        if (fetched == null) live else live + fetched.filter { f -> live.none { it.id == f.id } }

    /** Who asks: the chat's title, known when a chat asked, and the project's name. */
    fun who(r: SecretRequest, state: ServerState?): String {
        val chat = r.sessionId.takeIf { it.isNotEmpty() }?.let { id -> state?.terminals?.firstOrNull { it.id == id } }?.label
        val project = r.project.takeIf { it.isNotEmpty() }?.let { p -> state?.projects?.firstOrNull { it.alias.equals(p, true) }?.name?.ifEmpty { null } ?: p }
        return listOfNotNull(chat?.ifEmpty { null }, project).joinToString(", ")
    }
}

/**
 * What waits, live, and what answering it does; with the offer of a new lock after an old one. [chatId]: only what that
 * chat may answer (a bubble). [onDone]: one was answered.
 */
@Composable
fun rememberSecretPrompts(chatId: String? = null, onDone: () -> Unit = {}): SecretPromptUi {
    val api = LocalAppServices.current.api
    val ctx = LocalContext.current
    val live by api.events.secretRequests.collectAsStateWithLifecycle(initialValue = emptyList())
    var fetched by remember { mutableStateOf<List<SecretRequest>?>(null) }
    val inspecting = LocalInspectionMode.current
    LaunchedEffect(live) {
        if (inspecting) return@LaunchedEffect
        runCatching { api.secrets.list().requests }.getOrNull()?.let { fetched = it }
    }
    val server by api.events.state.collectAsStateWithLifecycle(initialValue = api.events.lastState)
    val all = SecretPrompts.merge(live, fetched)
    val requests = if (chatId == null) all else SecretPrompts.forChat(all, chatId, server?.terminals?.firstOrNull { it.id == chatId }?.project.orEmpty())
    var st by remember { mutableStateOf(SecretPromptState()) }
    // An old lock just accepted: "set a passphrase" now ('secret-upgrade'). Memory only.
    var upgrade by remember { mutableStateOf<PendingUpgrade?>(null) }
    val scope = rememberCoroutineScope()
    val shell by LocalAppServices.current.shell.state.collectAsStateWithLifecycle()
    val preauth = ChatSecretPreauth.supported(shell.capabilities) && server?.role != "collaborator"
    // Locks saved behind the fingerprint, for this server (BiometricPins).
    val keeper = LocalPinKeeper.current
    val serverKey = remember(api) { SavedPins.serverKey(api.transport.baseUrl) }
    val canAllow = { r: SecretRequest -> preauth && r.kind == "run" && r.sessionId.isNotEmpty() && (chatId == null || r.sessionId == chatId) }
    fun gone(r: SecretRequest) { fetched = fetched?.filter { it.id != r.id }; onDone() }
    fun say(words: String) = Toast.makeText(ctx.applicationContext, words, Toast.LENGTH_SHORT).show()
    fun answer(r: SecretRequest, pin: String, typed: Boolean) {
        val allow = if (st.allow && canAllow(r)) st.allowFor else null
        st = st.copy(armed = r.id, pin = pin, busy = r.id, error = null)
        scope.launch {
            st = try {
                val kept = api.secrets.approve(r.id, pin, allowForChat = allow)
                gone(r)
                say(if (allow != null && kept) "Allowed, and for this chat from now on" else "Allowed")
                if (SecretLocks.offerUpgrade(shell.capabilities, r.needsUpgrade)) upgrade = PendingUpgrade(r.secretId, r.secretName, r.lock, pin)
                // Asked to keep it: the fingerprint confirms.
                if (st.save && PinButtons.offerSave(keeper.on, keeper.saved(serverKey, r.secretId), typed)) keeper.save(serverKey, r.secretId, r.secretName, pin) { _, why -> if (why != null) say(why) }
                SecretPromptState(allowFor = st.allowFor)
            } catch (e: Exception) {
                // A saved lock the server refuses (the secret was made again, or its lock changed): forget it, so the new one can be saved.
                if (!typed && e is ApiException && e.status in 200..499) keeper.forget(serverKey, r.secretId)
                // The request still waits: the card stays and says why.
                st.copy(busy = null, pin = "", error = errorText(e))
            }
        }
    }
    upgrade?.let { up -> UpgradeLockDialog(api, up) { upgrade = null; onDone() } }
    return SecretPromptUi(
        requests, st,
        who = { SecretPrompts.who(it, server) },
        canAllow = canAllow,
        savedPin = { keeper.saved(serverKey, it.secretId) },
        canSave = { keeper.on && !keeper.saved(serverKey, it.secretId) },
        // Another card's answer begins empty.
        onArm = { st = SecretPromptState(armed = it.id, allowFor = st.allowFor, byHand = true) },
        onPin = { st = st.copy(pin = it, error = null) },
        onAllow = { st = st.copy(allow = it) },
        onAllowFor = { st = st.copy(allowFor = it) },
        onSave = { st = st.copy(save = it) },
        onUnlock = { r -> if (SecretLocks.lockOk(r.lock, st.pin)) answer(r, st.pin, typed = true) else st = st.copy(error = SecretLocks.askText(r.lock)) },
        onFingerprint = { r ->
            if (st.armed != r.id) st = SecretPromptState(armed = r.id, allowFor = st.allowFor, allow = st.allow && st.armed == null)
            keeper.unlock(serverKey, r.secretId, r.secretName, onPin = { pin -> answer(r, pin, typed = false) }, onFail = { why -> if (why != null) st = st.copy(error = why) })
        },
        onDeny = { r ->
            st = st.copy(armed = r.id, busy = r.id, error = null)
            scope.launch {
                st = try { api.secrets.deny(r.id); gone(r); say("Rejected"); SecretPromptState(allowFor = st.allowFor) } catch (e: Exception) { st.copy(busy = null, error = errorText(e)) }
            }
        },
    )
}

/** What waits, over the app ([SecretPromptDock]), live; without it a request made while another tab is open goes unseen. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SecretPromptRoute(overNav: Boolean = false) = SecretPromptDock(rememberSecretPrompts(), overNav = overNav && dsPhone() && !WindowInsets.isImeVisible)
