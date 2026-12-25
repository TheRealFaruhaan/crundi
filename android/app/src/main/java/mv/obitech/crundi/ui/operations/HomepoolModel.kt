package mv.obitech.crundi.ui.operations

import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.HomepoolOverview
import mv.obitech.crundi.api.model.HpKey
import mv.obitech.crundi.api.model.HpKeyInput
import mv.obitech.crundi.api.model.HpNode
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsWhen
import mv.obitech.crundi.ui.ds.DsWhenKind
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId

/*
 * The Homepool tab's words and figures (spec 7c, 3.8), apart from how they are drawn: the views and the one it opens
 * on, the summary, a key's exit state, a node's dot and lines, an exact expiry, and the add-access form's fields.
 */

/** The tab's views. Requests is there only while one waits, and first. */
enum class HpTab(val label: String, val icon: String) { Requests("Requests", "bell"), Networks("Networks", "network"), Access("Access", "key"), Activity("Activity", "history") }

/** The views shown: Requests first while [pending] wait, then Networks, Access, Activity. */
fun hpTabs(pending: Int): List<HpTab> = if (pending > 0) HpTab.entries.toList() else HpTab.entries.filter { it != HpTab.Requests }

/** The view on screen: the one chosen while it is still there, else Requests when one waits, else Networks. [keys]: some access is given. */
fun hpTab(chosen: HpTab?, pending: Int, keys: Boolean = true): HpTab = when {
    chosen != null && chosen in hpTabs(pending) -> chosen
    // The last request answered: its access is in Access.
    chosen == HpTab.Requests -> if (keys) HpTab.Access else HpTab.Networks
    pending > 0 -> HpTab.Requests
    else -> HpTab.Networks
}

object HpDimens {
    /** Phone or wide, the summary's tiles a line. */
    const val StatsPhone = 2
    const val StatsWide = 4
    /** A node key's QR code in the dialog that shows it once. */
    val Qr = 200.dp
    /** The compose lines' box in a key's page. */
    val ComposeMax = 160.dp
    /** The device's own activity in its card. */
    val DeviceLogMax = 180.dp
    /** The line of a node's mobile data, before its words. */
    val MobileW = 96.dp
}

// ─── The summary ───

/** The figures over each view, as the web's: nodes up of all, keys in use, data today through the keys, requests waiting. */
data class HpSummary(val nodesUp: Int, val nodes: Int, val keysInUse: Int, val keys: Int, val bytesToday: Long, val waiting: Int)

fun hpSummary(ov: HomepoolOverview) = HpSummary(
    nodesUp = ov.nodes.count { it.enabled && it.up && !it.paused && it.info?.paused != true },
    nodes = ov.nodes.size,
    keysInUse = ov.keys.count { it.refusal.isEmpty() },
    keys = ov.keys.size,
    bytesToday = ov.keys.sumOf { it.usage.bytes },
    waiting = ov.pending.size,
)

// ─── A key's exit ───

/** Where a key's traffic leaves now (the relay's status): through an exit it was given, from the server as its fallback, or nowhere. */
enum class HpExit(val word: String, val dot: DsDotKind) { Up("up", DsDotKind.Ok), Server("using the server", DsDotKind.Warn), None("none", DsDotKind.Bad) }

/** A key's exit state; null from an older server that sends no status. */
fun keyExit(k: HpKey): HpExit? {
    val s = k.status ?: return null
    return when {
        s.fallbackInUse -> HpExit.Server
        s.egressAvailable -> HpExit.Up
        else -> HpExit.None
    }
}

/** A key's exit now, in words: off, none and why (expired, the cap is used up), the server, up; "" from an older server that does not say. */
fun keyState(k: HpKey): String {
    val exit = keyExit(k)
    return when {
        !k.enabled -> "off"
        k.refusal.isNotEmpty() -> "none, ${k.refusal}"
        exit == HpExit.None && k.status?.refusal?.isNotEmpty() == true -> "none, ${k.status.refusal}"
        else -> exit?.word.orEmpty()
    }
}

/** The dot of a key's row: off grey, refused bad, else its exit's. */
fun keyDot(k: HpKey): DsDotKind = when {
    !k.enabled -> DsDotKind.Idle
    k.refusal.isNotEmpty() -> DsDotKind.Bad
    else -> keyExit(k)?.dot ?: DsDotKind.Idle
}

/** The kind of a key or request in a word. */
fun hpKindWord(kind: String): String = when (kind) {
    "chat" -> "Chat"
    "project" -> "Project"
    "browser" -> "Browsing"
    else -> "Software"
}

/** A chat by its title, or by its id where the server does not know it (an ended chat, an older server). */
internal fun chatName(title: String, id: String): String = if (title.isNotEmpty()) "“$title”" else if (id.isEmpty()) "a chat" else "chat " + id.take(8)

/** Who a key is for, in words; [name]: a project's name by its alias. */
fun keyWho(k: HpKey, name: (String) -> String = { it }): String = when (k.kind) {
    "chat" -> "Chat: ${chatName(k.chatTitle, k.chatId)}" + if (k.project.isNotEmpty()) " in ${name(k.project)}" else ""
    "project" -> "Project: every chat of ${if (k.project.isEmpty()) "a project" else name(k.project)}"
    "browser" -> "The PC browser"
    else -> if (k.portBlock) "Software, port block" else "Software, own login"
}

/** What a chat's, a project's or the PC browser's key is for: Crundi's tools use it, so there is nothing to copy. "" for software. */
fun keyPurpose(k: HpKey, name: (String) -> String = { it }): String = when (k.kind) {
    "chat" -> "Only ${if (k.chatTitle.isNotEmpty()) "the chat " else ""}${chatName(k.chatTitle, k.chatId)} leaves through it"
    "project" -> "Every chat of ${if (k.project.isEmpty()) "a project" else name(k.project)} leaves through it"
    "browser" -> "The PC browser’s homepool tabs leave through it"
    else -> null
}?.plus(", with the MCP tools homepool_proxy and homepool_fetch. Nothing to copy: Crundi gives the chat its key itself.").orEmpty()

/** The line under a key's name: through what, its exit now, its slots and until when. */
fun keyLine(k: HpKey, ov: HomepoolOverview, now: Long): String = listOfNotNull(
    "Through " + k.networks.joinToString(", ") { ov.networkName(it) }.ifEmpty { "no network" }, keyState(k).ifEmpty { null }, hpSlots(k.slots), hpExpires(k.expiresAt, now),
).joinToString(" · ")

/** "expires 24 Dec, 09:00", "expired 12:30", "no expiry". */
fun hpExpires(ms: Long?, now: Long, zone: ZoneId = ZoneId.systemDefault()): String =
    if (ms == null || ms <= 0) "no expiry" else (if (ms <= now) "expired " else "expires ") + SettingsWhen.at(ms, now, zone)

/** "8 slots", "1 slot". */
fun hpSlots(n: Int) = "$n slot" + if (n == 1) "" else "s"

// ─── A node ───

/** A node's dot: paused warn, up ok, else idle. */
fun nodeDot(n: HpNode): DsDotKind = when {
    !n.enabled -> DsDotKind.Idle
    n.up && (n.paused || n.info?.paused == true) -> DsDotKind.Warn
    n.up -> DsDotKind.Ok
    else -> DsDotKind.Idle
}

/** A node's state in words, as its dot says it. */
fun nodeWord(n: HpNode, now: Long): String = when {
    !n.enabled -> "Switched off"
    n.up && (n.paused || n.info?.paused == true) -> "Paused" + (n.info?.pauseReason?.ifEmpty { null }?.let { ": $it" } ?: "")
    n.up -> "Connected"
    n.lastSeenAt > 0 -> "Offline, last seen ${SettingsWhen.at(n.lastSeenAt, now)}"
    else -> "Never connected"
}

/** The line under a node's name: its state, what it is, the network it is on, since when it is up, what is open through it, its slots. */
fun nodeSub(n: HpNode, now: Long): String {
    val i = n.info
    return listOfNotNull(
        nodeWord(n, now),
        (if (n.kind == "crundi-app") "Crundi app" else "Standalone node") + ((i?.platform?.ifEmpty { null } ?: n.platform.ifEmpty { null })?.let { ", $it" } ?: ""),
        i?.network?.takeIf { n.up && it.isNotEmpty() },
        if (n.up && n.connectedAt > 0) "up since ${SettingsWhen.at(n.connectedAt, now)}" else null,
        if (n.up) "${n.streams} open" else null,
        hpSlots(n.slots),
    ).joinToString(" · ")
}

/** A node's mobile data today as a share of its cap, and in words; null when it has no cap (or the server does not say). */
data class HpMobile(val share: Float, val words: String)

fun hpMobile(bytes: Long, capMb: Int): HpMobile? {
    if (capMb <= 0) return null
    val cap = capMb * 1_048_576L
    return HpMobile((bytes.toDouble() / cap).toFloat().coerceIn(0f, 1f), "Mobile ${Fmt.bytes(bytes)} of ${Fmt.bytes(cap)}" + if (bytes >= cap) ", over its cap" else "")
}

fun nodeMobile(n: HpNode): HpMobile? = n.info?.let { hpMobile(it.mobileBytesToday, it.mobileCapMb) }

/** A node's data today: what the server counted, else what the node says. */
fun nodeBytes(n: HpNode): Long = if (n.usage.bytes > 0) n.usage.bytes else n.info?.bytesToday ?: 0

// ─── An exact expiry ───

/** Epoch ms as a picker's datetime value ("2026-12-24T09:00", local), or "" for none. */
fun hpWhenValue(ms: Long?, zone: ZoneId = ZoneId.systemDefault()): String =
    if (ms == null || ms <= 0) "" else DsWhen.value(DsWhenKind.DateTime, LocalDateTime.ofInstant(Instant.ofEpochMilli(ms), zone).toString().take(16))

/** A picker's datetime value as epoch ms, or null for none (or one that does not parse). */
fun hpWhenMs(v: String, zone: ZoneId = ZoneId.systemDefault()): Long? {
    val s = DsWhen.value(DsWhenKind.DateTime, v).ifEmpty { return null }
    return runCatching { LocalDateTime.parse(s).atZone(zone).toInstant().toEpochMilli() }.getOrNull()
}

/** The quick expiries: days from now, 0 never. */
val HP_QUICK = listOf(1 to "1 day", 7 to "7 days", 30 to "30 days", 0 to "Never")

/** [days] from [now] as a picker value; "" for 0 (never). */
fun hpQuick(days: Int, now: Long, zone: ZoneId = ZoneId.systemDefault()): String = if (days <= 0) "" else hpWhenValue(now + days * 86_400_000L, zone)

// ─── The add-access form ───

/**
 * What the add-access form holds while it is filled in (also Edit, and Change on a request). [edit]: the key exists,
 * so its kind, project and chat are fixed; [fromRequest]: the request's chat and project are fixed, its kind is not.
 */
data class HpKeyDraft(
    val kind: String = "software",
    val name: String = "",
    val chatId: String = "",
    val project: String = "",
    val networks: Set<String> = setOf(HomepoolOverview.SERVER),
    val fallback: Boolean = false,
    /** A picker's datetime value, "" never. */
    val expires: String = "",
    val cap: String = "",
    val slots: String = "8",
    val block: Boolean = false,
    val from: String = "homepool",
    val edit: Boolean = false,
    val fromRequest: Boolean = false,
) {
    val kindFixed: Boolean get() = edit
    val whoFixed: Boolean get() = edit || fromRequest

    /** What is wrong, by its row (name, project, chat, nets, expires, slots); empty when it can be sent. [was]: the expiry it had, which may have passed. */
    fun problems(now: Long, was: String = "", zone: ZoneId = ZoneId.systemDefault()): Map<String, String> = buildMap {
        if (kind == "software" && name.isBlank()) put("name", "Name the software")
        if (kind == "project" && project.isBlank()) put("project", "Pick the project")
        if (kind == "chat" && chatId.isBlank()) put("chat", "Give the chat’s id")
        if (networks.isEmpty()) put("nets", "Pick at least one network")
        if (expires.isNotEmpty() && expires != was && (hpWhenMs(expires, zone) ?: 0) <= now) put("expires", "Pick a time still to come, or Never")
        if (slots.isNotEmpty() && (slots.toIntOrNull() ?: 0) > SLOTS_MAX) put("slots", "0 to $SLOTS_MAX")
    }

    /** The key's fields, the networks in the overview's order; a port block only for software. */
    fun toInput(ov: HomepoolOverview, zone: ZoneId = ZoneId.systemDefault()): HpKeyInput {
        val block = kind == "software" && block
        return HpKeyInput(
            kind = kind, name = name.trim(), chatId = if (kind == "chat") chatId.trim() else "", project = if (kind == "chat" || kind == "project") project else "",
            networks = ov.networks.map { it.id }.filter { it in networks } + networks.filter { id -> ov.networks.none { it.id == id } },
            fallbackToServer = fallback, expiresAt = hpWhenMs(expires, zone),
            dailyCapMb = cap.toIntOrNull() ?: 0, slots = (slots.toIntOrNull() ?: 8).coerceIn(0, SLOTS_MAX),
            portBlock = block, allowFrom = if (block) from.split(',').map { it.trim() }.filter { it.isNotEmpty() } else emptyList(),
        )
    }

    companion object {
        private const val SLOTS_MAX = 32

        fun of(k: HpKeyInput, edit: Boolean = false, fromRequest: Boolean = false, zone: ZoneId = ZoneId.systemDefault()) = HpKeyDraft(
            kind = k.kind, name = k.name, chatId = k.chatId, project = k.project, networks = k.networks.toSet(), fallback = k.fallbackToServer,
            expires = hpWhenValue(k.expiresAt, zone), cap = if (k.dailyCapMb > 0) k.dailyCapMb.toString() else "", slots = k.slots.toString(),
            block = k.portBlock, from = k.allowFrom.joinToString(", ").ifEmpty { "homepool" }, edit = edit, fromRequest = fromRequest,
        )
    }
}
