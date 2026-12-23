package mv.obitech.crundi.ui.operations

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.PersistableBundle
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.Secret
import mv.obitech.crundi.ui.chats.ChatDays
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsNoMatch
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPage
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsSearch
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsEdge
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.ds.rememberDsSearch
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * The Secrets tab (build spec 7c, 3.11; the web's crundi-secrets.js): first what waits for an answer, then the secrets
 * kept, each with its eye, Copy and "…". Values are asked for with the lock each time, are on screen for 30 seconds at
 * most and go with the screen.
 */

/** How long a shown value stays before it is hidden again. */
const val REVEAL_MS = 30_000L
/** The search is offered from this many secrets up. */
private const val SEARCH_FROM = 8

/** What the tab shows. [secrets] null: not here yet. */
data class SecretsState(
    val secrets: List<Secret>? = null,
    /** Why they did not load; what is known stays under it. */
    val error: String? = null,
    /** Values shown now, by secret id. Memory only. */
    val shown: Map<String, String> = emptyMap(),
)

class SecretsEvents(
    /** Show its value (its lock is asked for), or hide it. */
    val onEye: (Secret) -> Unit = {},
    val onCopy: (Secret) -> Unit = {},
    val onEdit: (Secret) -> Unit = {},
    val onDelete: (Secret) -> Unit = {},
    val onAdd: () -> Unit = {},
    val onRetry: () -> Unit = {},
)

/** When a secret was made: "today", "yesterday", "12 days ago", then its day ("Fri 13 Nov"); "" when it does not say. */
fun secretAge(iso: String, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): String {
    val at = SettingsWhen.ms(iso)
    if (at <= 0) return ""
    val days = ChronoUnit.DAYS.between(ChatDays.dayOf(at, zone), ChatDays.dayOf(now, zone))
    return when {
        days <= 0 -> "today"
        days == 1L -> "yesterday"
        days < 30 -> "$days days ago"
        else -> ChatDays.label(at, now, zone)
    }
}

/** Puts a secret's value on the clipboard, marked so that Android does not show it. */
internal fun copySecret(ctx: Context, value: String) {
    val clip = ClipData.newPlainText("", value)
    clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
    ctx.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(clip)
}

@Composable
fun SecretsRoute() {
    val api = LocalAppServices.current.api
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val say = rememberToast()
    val shell by LocalAppServices.current.shell.state.collectAsStateWithLifecycle()
    val caps = shell.capabilities
    var s by remember { mutableStateOf(SecretsState()) }
    var tick by remember { mutableIntStateOf(0) }
    val reload = { tick++; Unit }
    LaunchedEffect(tick) {
        s = try { s.copy(secrets = api.secrets.list().secrets, error = null) }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { s.copy(error = errorOrUnsupported(e)) }
    }
    val asks = rememberSecretPrompts(onDone = reload)

    val shown = remember { mutableStateMapOf<String, String>() }
    for (id in shown.keys) key(id) { LaunchedEffect(Unit) { delay(REVEAL_MS); shown.remove(id) } }
    // Nothing shown outlives the screen, or the app being in front.
    DisposableEffect(Unit) { onDispose { shown.clear() } }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { shown.clear() }

    var ask by remember { mutableStateOf<LockAsk?>(null) }
    var editing by remember { mutableStateOf<Secret?>(null) }
    var adding by remember { mutableStateOf(false) }
    var upgrade by remember { mutableStateOf<PendingUpgrade?>(null) }
    var question by remember { mutableStateOf<SettingsQuestion?>(null) }
    fun copied(value: String) { copySecret(ctx, value); say("Copied") }

    SecretsScreen(
        s.copy(shown = shown.toMap()), asks,
        SecretsEvents(
            onEye = { x -> if (shown.remove(x.id) == null) ask = LockAsk(x, SHOW, "Show") },
            onCopy = { x -> shown[x.id]?.let(::copied) ?: run { ask = LockAsk(x, "Copy the value", "Copy") } },
            onEdit = { x -> if (SecretLocks.CAP_EDIT in caps) editing = x else say(ErrorWords.NOT_SUPPORTED) },
            onDelete = { x ->
                question = question("Delete ${x.name}?", "Its value cannot be brought back. Chats and factories that use it will no longer find it.", "Delete", danger = true, icon = "trash") {
                    scope.launch { try { api.secrets.delete(x.id); shown.remove(x.id); reload() } catch (e: Exception) { say(errorOrUnsupported(e)) } }
                }
            },
            onAdd = { adding = true },
            onRetry = reload,
        ),
    )
    DsTheme {
        ask?.let { a ->
            LockAskDialog(
                api, a, run = { lock -> val v = api.secrets.reveal(a.secret.id, lock); if (a.title == SHOW) shown[a.secret.id] = v else copied(v) }, onDone = { ask = null },
                // An old lock was accepted here: offer a new one ('secret-upgrade').
                onAccepted = { lock -> if (SecretLocks.offerUpgrade(caps, a.secret.needsUpgrade)) upgrade = PendingUpgrade(a.secret.id, a.secret.name, a.secret.lock, lock) },
            )
        }
        editing?.let { x -> EditSecretDialog(api, x) { saved -> editing = null; if (saved) { shown.remove(x.id); reload() } } }
        if (adding) AddSecretDialog(api, SecretLocks.CAP_PASSPHRASE in caps) { added -> adding = false; if (added) reload() }
        upgrade?.let { up -> UpgradeLockDialog(api, up) { np -> upgrade = null; if (np != null) reload() } }
        SettingsAsk(question) { question = null }
    }
}

private const val SHOW = "Show the value"

@Composable
fun SecretsScreen(s: SecretsState, asks: SecretPromptUi = SecretPromptUi(emptyList()), ev: SecretsEvents = SecretsEvents(), search: DsSearch = rememberDsSearch(), now: Long = System.currentTimeMillis()) = DsTheme {
    val list = s.secrets.orEmpty()
    val found = if (search.text.isEmpty()) list else list.filter { (it.name + " " + it.description).contains(search.text, ignoreCase = true) }
    Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        DsPageBar(
            "Secrets", search = search.takeIf { list.size >= SEARCH_FROM || search.query.isNotEmpty() }, searchHint = "Search secrets",
            actions = { DsButton("Add", ev.onAdd, small = true, icon = "plus", variant = DsButtonVariant.Primary) },
        )
        DsPage(Modifier.weight(1f)) {
            if (asks.requests.isNotEmpty()) DsListCard("Waiting for you", Modifier.fillMaxWidth(), count = asks.requests.size.toString(), warn = true) {
                for (r in asks.requests) key(r.id) { Box(Modifier.dsEdge(top = true)) { SecretRequestCard(r, asks) } }
            }
            when {
                s.error != null && s.secrets == null -> NotLoaded("the secrets", s.error, "key", ev.onRetry, fill = false)
                s.error != null -> DsAlertLine(DsAlertTone.Bad, "Could not refresh the secrets: ${s.error}", Modifier.fillMaxWidth(), actionLabel = "Retry", onAction = ev.onRetry)
                s.secrets == null -> DsLoading()
                list.isEmpty() -> DsEmpty(
                    "No secrets yet", icon = "key", body = "A key or a password kept here is sealed with your passphrase. Claude has to ask before it uses one.", fill = false,
                    actions = { DsButton("Add", ev.onAdd, variant = DsButtonVariant.Primary, icon = "plus") },
                )
                found.isEmpty() -> DsNoMatch(search.text, fill = false)
            }
            if (found.isNotEmpty()) DsListCard(null, Modifier.fillMaxWidth()) {
                for (x in found) key(x.id) { SecretRow(x, s.shown[x.id], ev, now) }
            }
        }
    }
}

/** A secret's row's own sizes (the web's sec-row). */
private object SecretRowDims {
    val Icon = 14.dp
    val MinH = 36.dp
    /** Where a value starts under its row: under the name, and on the phone nearly the row's own width. */
    val ValueStart = 26.dp
}

/**
 * One secret: its name in mono, "Old PIN" or "Old lock" when it wants a new one, what it is for and when it was made
 * (on the phone under it); the eye, Copy and "…". A shown value stands under it. Held: everything it does, as a menu.
 */
@Composable
private fun SecretRow(x: Secret, value: String?, ev: SecretsEvents, now: Long) {
    val phone = dsPhone()
    var more by remember { mutableStateOf(false) }
    var held by remember { mutableStateOf(false) }
    val age = remember(x.createdAt, now) { secretAge(x.createdAt, now) }
    val own = listOf(DsActItem("Edit", "pencil") { ev.onEdit(x) }, DsActItem("Delete", "trash", danger = true) { ev.onDelete(x) })
    Column(
        Modifier.fillMaxWidth().dsEdge(top = true)
            .pointerInput(Unit) { detectTapGestures(onLongPress = { held = true }) }
            .semantics { onLongClick("Menu") { held = true; true } }
            .padding(start = DsDimens.S3, end = DsDimens.S2, top = DsDimens.S2, bottom = DsDimens.S2),
    ) {
        Row(Modifier.fillMaxWidth().heightIn(min = SecretRowDims.MinH), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            DsIcon("key", size = SecretRowDims.Icon, tint = DsColors.T3)
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Text(x.name, style = (if (phone) DsType.SheetRow2 else DsType.Label).copy(fontFamily = DsType.Mono), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    if (x.needsUpgrade) DsTag(if (SecretLocks.passphrase(x.lock)) "Old lock" else "Old PIN")
                }
                if (x.description.isNotEmpty()) Text(x.description, style = DsType.Desc)
                if (phone && age.isNotEmpty()) Text(age, style = DsType.Meta)
            }
            if (!phone && age.isNotEmpty()) Text(age, style = DsType.Meta, maxLines = 1, softWrap = false)
            Row(horizontalArrangement = Arrangement.spacedBy(if (phone) 0.dp else DsDimens.S1)) {
                val at = if (phone) Modifier.size(DsDimens.Touch) else Modifier
                DsIconButton(if (value != null) "eye-off" else "eye", (if (value != null) "Hide" else "Show") + " the value of " + x.name, { ev.onEye(x) }, at, row = true)
                DsIconButton("copy", "Copy the value of " + x.name, { ev.onCopy(x) }, at, row = true)
                Box {
                    DsIconButton("more", "More for " + x.name, { more = true }, at, row = true, open = more)
                    DsActionMenu(more, { more = false }, dsActs(own), title = x.name, alignEnd = true)
                }
            }
        }
        if (value != null) DsOutputBox(
            value, Modifier.padding(start = if (phone) DsDimens.S1 else SecretRowDims.ValueStart, end = DsDimens.S1, top = DsDimens.S2, bottom = DsDimens.S1).semantics { contentDescription = "The value of " + x.name },
            follow = false, copy = false,
        )
        DsActionMenu(
            held, { held = false },
            dsActs(listOf(DsActItem(if (value != null) "Hide the value" else SHOW, if (value != null) "eye-off" else "eye") { ev.onEye(x) }, DsActItem("Copy the value", "copy") { ev.onCopy(x) }), own),
            title = x.name,
        )
    }
}
