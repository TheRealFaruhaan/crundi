package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.ui.components.ownScrollBox
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatHomepoolRequest
import mv.obitech.crundi.ui.components.errorOrUnsupported
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCard
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSegmentedToggles
import mv.obitech.crundi.ui.ds.DsSelectPill
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import java.time.Instant
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/**
 * The words of a homepool request's card (build spec 3, 3.14), the web's
 * crundi-chat-homepool.js; both are held to scripts/fixtures/homepool-card.json.
 */
object HomepoolWords {
    private val DAYS = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
    private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    private val PLACES = mapOf("settings" to " in Settings", "approvals" to " in Things waiting on you")

    /** The card's title, by what is asked. */
    fun title(kind: String, name: String): String = when (kind) {
        "software" -> "This chat asks for a software key “${name.ifEmpty { "software" }}”"
        "project" -> "This chat asks for access for its whole project"
        "browser" -> "This chat asks to browse through the PC browser’s homepool tabs"
        else -> "This chat asks for access"
    }

    /** Until when, in local time: the time on the same day, the weekday and time within six days, else the date (and year). */
    fun until(at: Long, now: Long, zone: ZoneId = ZoneId.systemDefault()): String {
        val a = Instant.ofEpochMilli(at).atZone(zone)
        val n = Instant.ofEpochMilli(now).atZone(zone)
        val hm = "%02d:%02d".format(a.hour, a.minute)
        val days = ChronoUnit.DAYS.between(n.toLocalDate(), a.toLocalDate())
        return when {
            days == 0L -> hm
            days in 1..6 -> "${DAYS[a.dayOfWeek.value - 1]} $hm"
            a.year != n.year -> "${a.dayOfMonth} ${MONTHS[a.monthValue - 1]} ${a.year}"
            else -> "${a.dayOfMonth} ${MONTHS[a.monthValue - 1]} $hm"
        }
    }

    private fun names(ids: List<String>, choices: List<Pair<String, String>>): String {
        val list = ids.map { id -> choices.firstOrNull { it.first == id }?.second?.takeIf { it.isNotEmpty() } ?: id }
        return if (list.size < 2) list.joinToString("") else list.dropLast(1).joinToString(", ") + " and " + list.last()
    }

    /** The answered line, ending with where it was answered when not in the chat (3.14); "" while it waits. */
    fun answered(r: ChatHomepoolRequest, now: Long, zone: ZoneId = ZoneId.systemDefault()): String {
        val where = PLACES[r.by].orEmpty()
        return when (r.status) {
            "refused" -> "Homepool request refused$where"
            "approved" -> when (r.kind) {
                "browser" -> "Homepool browsing approved$where"
                else -> buildString {
                    append(if (r.kind == "software") "Homepool key “${r.name.ifEmpty { "software" }}” approved" else "Homepool access approved")
                    val through = names(r.keyNetworks, r.choices)
                    if (through.isNotEmpty()) append(", through ").append(through)
                    if (r.expiresAt > 0) append(", until ").append(until(r.expiresAt, now, zone))
                    if (where.isNotEmpty() && (through.isNotEmpty() || r.expiresAt > 0)) append(",")
                    append(where)
                }
            }
            else -> ""
        }
    }

    /** Expiry choices: key, words, length in ms (0 never). */
    val EXPIRY = listOf(Triple("1h", "In 1 hour", 3_600_000L), Triple("1d", "In 1 day", 86_400_000L), Triple("7d", "In 7 days", 7 * 86_400_000L), Triple("30d", "In 30 days", 30 * 86_400_000L), Triple("never", "Never", 0L))

    /** The daily cap as typed: digits only (or nothing, for none). */
    fun capValid(text: String): Boolean = Regex("^\\s*\\d{0,7}\\s*$").matches(text)
}

/** What the owner set on a card waiting for an answer, kept by its request while the app lives (the list may draw it again). */
data class HomepoolDraft(
    val networks: List<String>,
    val expiry: String = "never",
    val cap: String = "",
    val fallback: Boolean = false,
    val scope: String = "chat",
) {
    companion object {
        /** As asked: the networks the chat named (those the owner has), else the server. */
        fun of(r: ChatHomepoolRequest): HomepoolDraft {
            val ids = r.choices.map { it.first }
            val asked = r.networks.filter { it in ids }
            return HomepoolDraft(asked.ifEmpty { if ("server" in ids) listOf("server") else ids.take(1) })
        }
    }
}

private object HomepoolDrafts { val all = mutableStateMapOf<String, HomepoolDraft>() }

/**
 * A homepool request in the chat (an entry of kind "homepool", capability
 * "homepool-in-chat"): the plug of build spec 1.5 that ChatEntryView calls.
 * Pending, the owner sets the limits and approves or refuses, here; answered
 * (here, in Settings or in "Things waiting on you") it is one line, and the
 * server's patch makes it so everywhere at once.
 */
@Composable
fun HomepoolCard(e: ChatEntry, @Suppress("UNUSED_PARAMETER") actions: EntryActions? = null, modifier: Modifier = Modifier) {
    val r = e.homepool ?: return
    val api = LocalAppServices.current.api
    val scope = rememberCoroutineScope()
    var busy by remember(r.requestId) { mutableStateOf("") }
    var error by remember(r.requestId) { mutableStateOf<String?>(null) }
    // Answered here: drawn so at once, until the server's patch says the same.
    var local by remember(r.requestId) { mutableStateOf<ChatHomepoolRequest?>(null) }
    val shown = if (r.pending) local ?: r else r
    if (!shown.pending) HomepoolDrafts.all.remove(r.requestId)
    val draft = HomepoolDrafts.all[r.requestId] ?: HomepoolDraft.of(r)
    fun decide(approve: Boolean) {
        if (busy.isNotEmpty()) return
        busy = if (approve) "approve" else "refuse"; error = null
        val d = draft
        val exp = HomepoolWords.EXPIRY.firstOrNull { it.first == d.expiry }?.third ?: 0L
        val expiresAt = if (exp > 0) System.currentTimeMillis() + exp else null
        val cap = d.cap.trim().toIntOrNull() ?: 0
        scope.launch {
            try {
                if (!approve) api.homepool.decideFromChat(r.requestId, false)
                else if (r.kind == "browser") api.homepool.decideFromChat(r.requestId, true, scope = d.scope)
                else api.homepool.decideFromChat(r.requestId, true, networks = d.networks, expiresAt = expiresAt, dailyCapMb = cap, fallbackToServer = d.fallback)
                local = r.copy(
                    status = if (approve) "approved" else "refused", by = "chat",
                    keyNetworks = if (approve && r.kind != "browser") d.networks else emptyList(), expiresAt = expiresAt ?: 0L,
                    dailyCapMb = cap, fallbackToServer = d.fallback,
                )
            } catch (t: Exception) {
                error = if (t is mv.obitech.crundi.api.ApiException && t.status == 403) "Only the owner can answer this" else errorOrUnsupported(t)
            }
            busy = ""
        }
    }
    HomepoolCardView(
        shown, System.currentTimeMillis(), draft, busy, error,
        onDraft = { HomepoolDrafts.all[r.requestId] = it },
        onApprove = { decide(true) }, onRefuse = { decide(false) }, modifier = modifier,
    )
}

/** The card as drawn: [r] the request, [draft] what is set so far, [busy] "approve" or "refuse" while it goes. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun HomepoolCardView(
    r: ChatHomepoolRequest,
    now: Long,
    draft: HomepoolDraft,
    busy: String = "",
    error: String? = null,
    onDraft: (HomepoolDraft) -> Unit = {},
    onApprove: () -> Unit = {},
    onRefuse: () -> Unit = {},
    modifier: Modifier = Modifier,
) = DsTheme {
    // Answered: one plain line, no frame (as the answered permission and question are).
    if (!r.pending) {
        Row(modifier.fillMaxWidth().testTag("homepool-answered"), horizontalArrangement = Arrangement.spacedBy(DsDimens.PillGap), verticalAlignment = Alignment.Top) {
            DsIcon("homepool", Modifier.padding(top = 3.dp), size = DsDimens.IconRow, tint = DsColors.T3)
            Text(HomepoolWords.answered(r, now), style = DsType.Desc)
        }
        return@DsTheme
    }
    DsCard(modifier.fillMaxWidth()) {
        val browser = r.kind == "browser"
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.PillGap), verticalAlignment = Alignment.CenterVertically) {
                DsIcon("homepool", size = DsDimens.IconRow, tint = DsColors.T3)
                Text("Homepool", style = DsType.Meta)
            }
            Text(HomepoolWords.title(r.kind, r.name), style = DsType.CardTitle)
            if (r.reason.isNotEmpty()) Text(r.reason, style = DsType.Desc)
            if (browser) {
                Limit("For") {
                    DsSegmented(listOf("This chat", "The whole project"), if (draft.scope == "project") 1 else 0, { onDraft(draft.copy(scope = if (it == 1) "project" else "chat")) }, enabled = busy.isEmpty())
                }
            } else {
                Limit("Networks") {
                    Box(Modifier.ownScrollBox().horizontalScroll(rememberScrollState())) {
                        DsSegmentedToggles(r.choices.map { it.second.ifEmpty { it.first } }, r.choices.map { it.first in draft.networks }, { i ->
                            val id = r.choices[i].first
                            onDraft(draft.copy(networks = if (id in draft.networks) draft.networks - id else draft.networks + id))
                        }, enabled = busy.isEmpty())
                    }
                }
                Limit("Expires") {
                    var open by remember { mutableStateOf(false) }
                    Box {
                        DsSelectPill(HomepoolWords.EXPIRY.firstOrNull { it.first == draft.expiry }?.second ?: "Never", { open = true }, open = open, enabled = busy.isEmpty())
                        DsMenu(open, { open = false }, title = "Expires") {
                            for ((k, words, _) in HomepoolWords.EXPIRY) DsMenuItem(words, { onDraft(draft.copy(expiry = k)); open = false }, selected = k == draft.expiry)
                        }
                    }
                }
                Limit("Daily cap") {
                    DsTextField(
                        draft.cap, { onDraft(draft.copy(cap = it.take(7))) }, Modifier.widthIn(max = DsDimens.PopMinW),
                        placeholder = "None", enabled = busy.isEmpty(), isError = !HomepoolWords.capValid(draft.cap), errorText = "The daily cap is a number of megabytes",
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        trailing = { Text("MB", style = DsType.Meta.copy(fontFamily = DsType.Mono)) },
                    )
                }
                Row(
                    Modifier.fillMaxWidth().heightIn(min = DsDimens.Touch)
                        .toggleable(draft.fallback, enabled = busy.isEmpty(), role = Role.Switch) { onDraft(draft.copy(fallback = it)) },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("Fall back to the server", style = DsType.Control, modifier = Modifier.weight(1f))
                    DsSwitch(draft.fallback, null, "Fall back to the server")
                }
            }
            val why = when {
                !browser && draft.networks.isEmpty() -> "Pick at least one network"
                !browser && !HomepoolWords.capValid(draft.cap) -> "The daily cap is a number of megabytes"
                else -> null
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2), itemVerticalAlignment = Alignment.CenterVertically) {
                DsButton("Approve", onApprove, variant = DsButtonVariant.Primary, small = true, busy = busy == "approve", enabled = why == null && (busy.isEmpty() || busy == "approve"))
                DsButton("Refuse", onRefuse, small = true, busy = busy == "refuse", enabled = busy.isEmpty() || busy == "refuse")
                if (error != null) Text(error, style = DsType.Meta.copy(color = DsColors.Bad))
                else if (why != null) Text(why, style = DsType.Meta)
            }
        }
    }
}

/** One limit: its name (12 --t3) over its control. */
@Composable
private fun Limit(label: String, control: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        Text(label, style = DsType.Meta)
        control()
    }
}
