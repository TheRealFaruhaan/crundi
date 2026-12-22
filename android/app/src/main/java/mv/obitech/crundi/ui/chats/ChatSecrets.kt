package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.ui.platform.testTag
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.ds.DsPopoverPanel
import mv.obitech.crundi.ui.ds.DsRow2
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSeparator
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.mapNotNull
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.decodeFromJsonElement
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.model.ChatSecretGrant
import mv.obitech.crundi.api.model.Secret
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.components.ButtonKind
import mv.obitech.crundi.ui.components.CrundiButton
import mv.obitech.crundi.ui.components.CrundiTextField
import mv.obitech.crundi.ui.components.DialogCard
import mv.obitech.crundi.ui.components.errorOrUnsupported
import mv.obitech.crundi.ui.operations.CheckRow
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.Dimens

/**
 * Secrets pre-authorised for ONE chat, as the web's (app/vendor/crundi-chat-secrets.js):
 * the person picks secrets and a duration and types each PIN once; the server
 * checks them and keeps them in its memory for this chat only, so this chat's
 * secret_run uses them without asking. Only to run: secret_get still asks,
 * and no value is ever shown. Offered only when the server lists
 * [CAPABILITY]; an older server has none of it.
 */
object ChatSecretPreauth {
    /** The handshake's name for it (src/client-version.js CAPABILITIES). */
    const val CAPABILITY = "chat-secret-preauth"
    fun supported(capabilities: Set<String>): Boolean = CAPABILITY in capabilities

    const val TITLE = "Secrets for this chat"
    const val HINT = "A pre-authorised secret lets this chat run commands with it without asking for the PIN or passphrase. Only to run: its value is never shown, and Claude reading a value still asks you every time. They are kept in the server's memory only, for this chat only."
    const val ALLOW_HINT = "This chat may then run commands with this secret without asking, until then. Its value is never shown."

    /** Grants the clock has not passed. */
    fun active(grants: List<ChatSecretGrant>, now: Long): List<ChatSecretGrant> = grants.filter { g -> g.expiresAt == null || (parse(g.expiresAt) ?: Long.MAX_VALUE) > now }

    /** "until 14:05 (42 min left)", or "until this chat ends". */
    fun describe(g: ChatSecretGrant, now: Long, zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): String {
        val at = g.expiresAt?.let(::parse) ?: return "until this chat ends"
        val mins = ((at - now).coerceAtLeast(0) + 30_000) / 60_000
        val left = when {
            mins < 1 -> "less than a minute"
            mins < 60 -> "$mins min"
            else -> "${mins / 60} h" + if (mins % 60 != 0L) " ${mins % 60} min" else ""
        }
        val t = java.time.Instant.ofEpochMilli(at).atZone(zone)
        return "until %02d:%02d (%s left)".format(t.hour, t.minute, left)
    }

    private fun parse(iso: String): Long? = runCatching { java.time.Instant.parse(iso).toEpochMilli() }.getOrNull()

    /** The dialog's form after ticking or unticking a secret (its PIN goes with it). */
    fun toggle(f: ChatSecretsForm, id: String): ChatSecretsForm =
        if (id in f.chosen) f.copy(chosen = f.chosen - id, pins = f.pins - id, filled = f.filled - id, error = null) else f.copy(chosen = f.chosen + id, error = null)

    /** A secret's lock kind, as the list says ("pin" when it does not: an older server). */
    fun lockOf(f: ChatSecretsForm, id: String): String = f.secrets?.firstOrNull { it.id == id }?.lock ?: "pin"

    /** Typed by the person: kept as the lock's field keeps it. */
    fun pin(f: ChatSecretsForm, id: String, typed: String): ChatSecretsForm =
        f.copy(pins = f.pins + (id to mv.obitech.crundi.ui.operations.SecretLocks.filter(lockOf(f, id), typed)), filled = f.filled - id, error = null, bad = if (f.bad == id) null else f.bad)

    /** Filled in from the fingerprint (BiometricPins): remembered as such, so a refusal forgets the saved one. */
    fun filledIn(f: ChatSecretsForm, id: String, saved: String): ChatSecretsForm =
        f.copy(pins = f.pins + (id to saved), filled = f.filled + id, error = null, bad = if (f.bad == id) null else f.bad)

    /** After a refusal naming [bad]: the saved lock to forget from the phone, when that one came from the fingerprint. */
    fun refusedSaved(f: ChatSecretsForm, bad: String?): String? = bad?.takeIf { it in f.filled }

    /** After a grant: the chosen secrets on an old lock, with the lock just accepted, to offer the upgrade for. */
    fun upgrades(f: ChatSecretsForm, pins: Map<String, String>): List<mv.obitech.crundi.ui.operations.PendingUpgrade> =
        pins.mapNotNull { (id, pin) -> f.secrets?.firstOrNull { it.id == id && it.needsUpgrade }?.let { mv.obitech.crundi.ui.operations.PendingUpgrade(id, it.name, it.lock, pin) } }

    /** What is wrong before sending, or null. */
    fun problem(f: ChatSecretsForm): Pair<String, String?>? {
        if (f.chosen.isEmpty()) return "Choose at least one secret." to null
        val missing = f.chosen.firstOrNull { !mv.obitech.crundi.ui.operations.SecretLocks.lockOk(lockOf(f, it), f.pins[it].orEmpty()) }
        return missing?.let { "Enter the PIN or passphrase of each secret chosen." to it }
    }

    /** A chat's list from the server's `chat-secrets` event. */
    fun fromEvent(obj: kotlinx.serialization.json.JsonObject, chatId: String): List<ChatSecretGrant>? {
        if (obj.str("sessionId") != chatId) return null
        return runCatching { CrundiJson.decodeFromJsonElement<List<ChatSecretGrant>>(obj["grants"] ?: JsonArray(emptyList())) }.getOrNull()
    }
}

/** The dialog's state. [secrets] null while loading. */
data class ChatSecretsForm(
    val grants: List<ChatSecretGrant> = emptyList(),
    val secrets: List<Secret>? = null,
    val chosen: List<String> = emptyList(),
    val pins: Map<String, String> = emptyMap(),
    val duration: String = "1h",
    val error: String? = null,
    /** The secret whose PIN was wrong. */
    val bad: String? = null,
    /** The secrets whose lock was filled in from the fingerprint (BiometricPins), not typed. */
    val filled: Set<String> = emptySet(),
    val busy: Boolean = false,
    /** A secret being revoked (or "*" for all). */
    val revoking: String? = null,
    /** The form to pre-authorise more is open ("Pre-authorise a secret"). */
    val adding: Boolean = false,
)

class ChatSecretsActions(
    val onToggle: (String) -> Unit = {},
    val onPin: (String, String) -> Unit = { _, _ -> },
    val onDuration: (String) -> Unit = {},
    val onGrant: () -> Unit = {},
    val onRevoke: (ChatSecretGrant) -> Unit = {},
    val onRevokeAll: () -> Unit = {},
    val onClose: () -> Unit = {},
    /** "Pre-authorise a secret": the form opens in the popover. */
    val onAdd: () -> Unit = {},
    val onCancelAdd: () -> Unit = {},
)

/**
 * The popover's parts (3.7.3), stateless for tests: a row per secret
 * pre-authorised now (key 13, the name, until when in mono --t3, Revoke x),
 * then "Pre-authorise a secret", which opens today's form in the same
 * popover: the secrets to tick, the PIN or passphrase box (and the
 * fingerprint), "For how long" as a segmented control, Pre-authorise.
 */
@Composable
internal fun ColumnScope.ChatSecretsBody(
    f: ChatSecretsForm, now: Long, a: ChatSecretsActions,
    savedPin: (String) -> Boolean = { false },
    onFingerprint: (String) -> Unit = {},
) {
    val grants = ChatSecretPreauth.active(f.grants, now)
    if (grants.isEmpty()) Text("Nothing is pre-authorised for this chat.", style = DsType.Desc, modifier = Modifier.padding(horizontal = DsDimens.S2, vertical = DsDimens.S1))
    for (g in grants) DsRow2(
        g.name.ifEmpty { "A secret" }, {}, Modifier.testTag("secret-grant-" + g.secretId),
        sub = if (f.revoking == g.secretId || f.revoking == "*") "Revoking…" else ChatSecretPreauth.describe(g, now),
        subMono = true, opens = false,
        status = { DsIcon("key", size = DsDimens.IconRow, tint = DsColors.T2) },
        action = { DsIconButton("x", "Revoke " + g.name.ifEmpty { "this secret" }, { a.onRevoke(g) }, row = true, enabled = f.revoking == null) },
    )
    if (!f.adding) {
        f.error?.let { Text(it, style = DsType.Meta.copy(color = DsColors.Bad), modifier = Modifier.padding(horizontal = DsDimens.S2, vertical = DsDimens.S1)) }
        Row(Modifier.fillMaxWidth().padding(DsDimens.S2), horizontalArrangement = Arrangement.Start) {
            DsButton("Pre-authorise a secret", a.onAdd, small = true, icon = "plus", modifier = Modifier.testTag("secrets-add"))
        }
        return
    }
    DsSheetSeparator()
    val list = f.secrets
    // The secrets scroll in a room of their own, so the buttons under them stay in reach, even in a bubble's short window.
    Column(Modifier.heightIn(max = DsDimens.SecretsListMaxH).verticalScroll(rememberScrollState())) {
        when {
            list == null -> Text("Loading the secrets…", style = DsType.Desc, modifier = Modifier.padding(DsDimens.S2))
            list.isEmpty() -> Text("There are no secrets yet. Add them under Secrets.", style = DsType.Desc, modifier = Modifier.padding(DsDimens.S2))
            else -> for (s in list) {
                DsSheetRow(null, s.name, { a.onToggle(s.id) }, ticked = s.id in f.chosen, mono = true, padH = DsDimens.S2)
                if (s.id in f.chosen) Row(
                    Modifier.fillMaxWidth().padding(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S1),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
                ) {
                    PinBox(f.pins[s.id].orEmpty(), { a.onPin(s.id, it) }, bad = f.bad == s.id, label = "PIN for ${s.name}", lock = s.lock)
                    if (mv.obitech.crundi.PinButtons.fingerprint(savedPin(s.id), f.pins[s.id].orEmpty())) mv.obitech.crundi.ui.operations.FingerprintButton({ onFingerprint(s.id) }, enabled = !f.busy)
                }
            }
        }
    }
    Text("For how long", style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.padding(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S2, bottom = DsDimens.S1))
    val presets = ChatSecretGrant.PRESETS
    DsSegmented(presets.map { it.second }, presets.indexOfFirst { it.first == f.duration }.coerceAtLeast(0), { a.onDuration(presets[it].first) }, Modifier.padding(horizontal = DsDimens.S2))
    f.error?.let { Text(it, style = DsType.Meta.copy(color = DsColors.Bad), modifier = Modifier.padding(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S2)) }
    Row(Modifier.fillMaxWidth().padding(DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End)) {
        DsButton("Cancel", a.onCancelAdd, small = true, variant = DsButtonVariant.Ghost)
        DsButton("Pre-authorise", { if (!f.busy) a.onGrant() }, small = true, variant = DsButtonVariant.Primary, busy = f.busy, modifier = Modifier.testTag("secrets-grant"))
    }
}

/** "Revoke all", the head action when more than one is pre-authorised. */
@Composable
private fun RevokeAll(f: ChatSecretsForm, now: Long, a: ChatSecretsActions): (@Composable () -> Unit)? =
    if (ChatSecretPreauth.active(f.grants, now).size > 1) ({ DsButton("Revoke all", a.onRevokeAll, small = true, variant = DsButtonVariant.Ghost, enabled = f.revoking == null) }) else null

/** The popover as it stands, not floating: for previews and screenshots. */
@Composable
fun ChatSecretsCard(
    f: ChatSecretsForm, now: Long, a: ChatSecretsActions, modifier: Modifier = Modifier,
    /** A PIN for this secret is saved behind the fingerprint (BiometricPins): it can fill the box. */
    savedPin: (String) -> Boolean = { false },
    onFingerprint: (String) -> Unit = {},
) {
    DsTheme {
        DsPopoverPanel(ChatSecretPreauth.TITLE, modifier, note = ChatSecretPreauth.HINT, headAction = RevokeAll(f, now, a)) {
            ChatSecretsBody(f, now, a, savedPin, onFingerprint)
        }
    }
}

/** The popover where it opens: by the key button, a sheet on a phone. */
@Composable
fun ChatSecretsPopover(
    f: ChatSecretsForm, now: Long, a: ChatSecretsActions,
    savedPin: (String) -> Boolean = { false },
    onFingerprint: (String) -> Unit = {},
) {
    DsTheme {
        DsPopover(true, a.onClose, ChatSecretPreauth.TITLE, Modifier.testTag("chat-secrets"), note = ChatSecretPreauth.HINT, headAction = RevokeAll(f, now, a)) {
            ChatSecretsBody(f, now, a, savedPin, onFingerprint)
        }
    }
}

@Composable
internal fun PinBox(value: String, onValue: (String) -> Unit, bad: Boolean = false, label: String = "PIN", lock: String = "pin") {
    val pass = mv.obitech.crundi.ui.operations.SecretLocks.passphrase(lock)
    Column(Modifier.width(if (pass) 150.dp else 118.dp)) {
        // A 6-digit PIN as always, or a passphrase ('secret-passphrase').
        mv.obitech.crundi.ui.operations.LockField(value, onValue, lock)
        if (bad) Text(mv.obitech.crundi.ui.operations.SecretLocks.wrongText(lock), style = CrundiType.Meta.copy(color = CrundiColors.Red))
    }
}

/** This chat's grants, kept current: loaded once, then each `chat-secrets` event. Empty while unsupported. */
@Composable
fun rememberChatGrants(api: CrundiClient, chatId: String, supported: Boolean): List<ChatSecretGrant> {
    var grants by remember(chatId) { mutableStateOf<List<ChatSecretGrant>>(emptyList()) }
    val inspecting = LocalInspectionMode.current
    LaunchedEffect(chatId, supported) {
        if (!supported || inspecting) return@LaunchedEffect
        runCatching { api.secrets.chatGrants(chatId) }.getOrNull()?.let { grants = it }
        chatSecretEvents(api, chatId).collect { grants = it }
    }
    return grants
}

private fun chatSecretEvents(api: CrundiClient, chatId: String): Flow<List<ChatSecretGrant>> =
    api.events.changes("chat-secrets").mapNotNull { ChatSecretPreauth.fromEvent(it.data, chatId) }

/** The dialog, live, over the chat. */
@Composable
fun ChatSecretsRoute(api: CrundiClient, chatId: String, grants: List<ChatSecretGrant>, onClose: () -> Unit) {
    var f by remember(chatId) { mutableStateOf(ChatSecretsForm(grants = grants)) }
    // The times shown ("42 min left") are worked out when it opens: nothing ticks while it is open (2.8).
    val now = remember(chatId) { System.currentTimeMillis() }
    val scope = rememberCoroutineScope()
    LaunchedEffect(grants) { f = f.copy(grants = grants) }
    LaunchedEffect(chatId) {
        f = try { f.copy(secrets = api.secrets.list().secrets) } catch (e: Exception) { f.copy(secrets = emptyList(), error = errorOrUnsupported(e)) }
    }
    fun close() { f = f.copy(pins = emptyMap()); onClose() }
    val keeper = mv.obitech.crundi.LocalPinKeeper.current
    val serverKey = remember(api) { mv.obitech.crundi.SavedPins.serverKey(api.transport.baseUrl) }
    val shell by mv.obitech.crundi.ui.shell.LocalAppServices.current.shell.state.collectAsStateWithLifecycle()
    // Old locks just accepted, offered one at a time ('secret-upgrade'). Memory only.
    var upgrades by remember(chatId) { mutableStateOf<List<mv.obitech.crundi.ui.operations.PendingUpgrade>>(emptyList()) }
    ChatSecretsPopover(f, now, savedPin = { keeper.saved(serverKey, it) }, onFingerprint = { id ->
        val name = f.secrets?.firstOrNull { it.id == id }?.name.orEmpty()
        keeper.unlock(serverKey, id, name, onPin = { pin -> f = ChatSecretPreauth.filledIn(f, id, pin) }, onFail = { why -> if (why != null) f = f.copy(error = why) })
    }, a = ChatSecretsActions(
        onToggle = { f = ChatSecretPreauth.toggle(f, it) },
        onPin = { id, v -> f = ChatSecretPreauth.pin(f, id, v) },
        onDuration = { f = f.copy(duration = it) },
        onAdd = { f = f.copy(adding = true, error = null) },
        onCancelAdd = { f = f.copy(adding = false, chosen = emptyList(), pins = emptyMap(), filled = emptySet(), error = null, bad = null) },
        onGrant = grant@{
            ChatSecretPreauth.problem(f)?.let { (msg, bad) -> f = f.copy(error = msg, bad = bad); return@grant }
            val pins = f.chosen.associateWith { f.pins[it].orEmpty() }
            f = f.copy(busy = true, error = null, bad = null)
            scope.launch {
                f = try {
                    val g = api.secrets.grantChat(chatId, pins, f.duration)
                    if (mv.obitech.crundi.ui.operations.SecretLocks.CAP_UPGRADE in shell.capabilities) upgrades = upgrades + ChatSecretPreauth.upgrades(f, pins)
                    f.copy(grants = g, chosen = emptyList(), pins = emptyMap(), filled = emptySet(), busy = false, adding = false)
                } catch (e: Exception) {
                    val bad = (e as? mv.obitech.crundi.api.ApiException)?.body?.str("secretId")
                    val who = f.secrets?.firstOrNull { it.id == bad }?.name
                    // A lock filled in from the fingerprint that the server refuses (the
                    // secret was made again, or its lock changed): forget it from the
                    // phone, so the new one can be saved.
                    ChatSecretPreauth.refusedSaved(f, bad)?.let { keeper.forget(serverKey, it) }
                    f.copy(busy = false, bad = bad, pins = if (bad != null) f.pins - bad else f.pins, filled = if (bad != null) f.filled - bad else f.filled, error = (if (who != null) "$who: " else "") + errorOrUnsupported(e))
                }
            }
        },
        onRevoke = { g ->
            f = f.copy(revoking = g.secretId)
            scope.launch { f = try { f.copy(grants = api.secrets.revokeChat(chatId, g.secretId), revoking = null) } catch (e: Exception) { f.copy(revoking = null, error = errorOrUnsupported(e)) } }
        },
        onRevokeAll = {
            f = f.copy(revoking = "*")
            scope.launch { f = try { f.copy(grants = api.secrets.revokeAllChat(chatId), revoking = null) } catch (e: Exception) { f.copy(revoking = null, error = errorOrUnsupported(e)) } }
        },
        onClose = ::close,
    ))
    upgrades.firstOrNull()?.let { up -> mv.obitech.crundi.ui.operations.UpgradeLockDialog(api, up) { upgrades = upgrades.drop(1) } }
}

/**
 * "Secrets for this chat" asked for from outside the chat: a workbench pane's
 * menu, where the chat's own header (with its lock and menu) is not drawn.
 * The chat with that id opens its secrets sheet.
 */
object ChatSecretsBus {
    private val flow = kotlinx.coroutines.flow.MutableSharedFlow<String>(extraBufferCapacity = 8)
    val opens: kotlinx.coroutines.flow.SharedFlow<String> get() = flow
    fun open(chatId: String) { flow.tryEmit(chatId) }
}
