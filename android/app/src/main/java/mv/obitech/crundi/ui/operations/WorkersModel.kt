package mv.obitech.crundi.ui.operations

import mv.obitech.crundi.api.model.CleanResult
import mv.obitech.crundi.api.model.StorageCopy
import mv.obitech.crundi.api.model.StorageReport
import mv.obitech.crundi.api.model.StorageTemp
import mv.obitech.crundi.api.model.Worker
import mv.obitech.crundi.api.model.WorkerStorage
import mv.obitech.crundi.ui.ds.DsDotKind
import java.time.Instant
import java.time.ZoneId
import java.util.Locale
import kotlin.math.roundToLong

/*
 * The Workers tab's words and choices, without any drawing: the same as the web's CrundiWorkers._
 * (app/vendor/crundi-workers.js), held to the one example both clients read, scripts/fixtures/workers-storage-ui.json
 * (WorkersModelTest). docs/design-system.md, Patterns, Workers, says how they are shown.
 */

private const val DAY = 86_400_000L

/** Bytes as the screens show them: 412 B, 3.1 KB, 820 MB, 14.2 GB, 476 GB (one decimal under 100, none from 100). */
fun wkSize(bytes: Double): String {
    if (bytes < 1024) return "${Math.round(bytes).coerceAtLeast(0)} B"
    val units = listOf("KB", "MB", "GB", "TB")
    var v = bytes / 1024
    var i = 0
    while (v >= 1024 && i < units.size - 1) { v /= 1024; i++ }
    val t = if (v < 100) String.format(Locale.ROOT, "%.1f", Math.round(v * 10) / 10.0).removeSuffix(".0") else Math.round(v).toString()
    return "$t ${units[i]}"
}
fun wkSize(bytes: Long): String = wkSize(bytes.toDouble())
private fun mbBytes(mb: Long): Double = mb * 1_048_576.0

/** "just now", "4 min ago", "3 h ago", "2 d ago"; "" for never. */
fun wkAgo(at: Long, now: Long): String {
    if (at <= 0) return ""
    return mv.obitech.crundi.ui.ds.DsAgo.SHORT.words(at, now)
}

/** "24 Oct 2026", as dates are written everywhere in Crundi. */
fun wkDay(ms: Long, zone: ZoneId = ZoneId.systemDefault()): String {
    val d = Instant.ofEpochMilli(ms).atZone(zone)
    return "${d.dayOfMonth} ${MONTHS[d.monthValue - 1]} ${d.year}"
}
/** "17:08". */
fun wkClock(ms: Long, zone: ZoneId = ZoneId.systemDefault()): String {
    val d = Instant.ofEpochMilli(ms).atZone(zone)
    return "%02d:%02d".format(d.hour, d.minute)
}
private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

private fun plural(n: Long, one: String, many: String = one + "s") = "$n ${if (n == 1L) one else many}"
fun wkPlural(n: Int, one: String, many: String = one + "s") = plural(n.toLong(), one, many)

/** What runs it, in words: tray, headless, electron and native. */
val WK_KIND = mapOf("tray" to "Tray app", "headless" to "Headless", "electron" to "Crundi PC client", "native" to "Crundi PC client")
private val WK_OS = mapOf("windows" to "Windows", "macos" to "macOS", "linux" to "Linux")
fun wkOs(os: String) = WK_OS[os] ?: os

fun wkUpdates(w: Worker): String = when (w.updates) { "self" -> "updates itself"; "app" -> "updates with the PC app"; else -> "" }

/** Its dot: ok online, warn paused, idle offline, bad revoked. */
fun wkDot(w: Worker): DsDotKind = when {
    w.revoked -> DsDotKind.Bad
    !w.online -> DsDotKind.Idle
    w.paused -> DsDotKind.Warn
    else -> DsDotKind.Ok
}

/** What a PC is, in one line: "Windows x86_64 · 16 threads · 14 GB RAM · NVIDIA GeForce RTX 2060". */
fun wkWhat(w: Worker): String {
    val i = w.info ?: return ""
    val bits = mutableListOf<String>()
    if (i.os.isNotEmpty()) bits += wkOs(i.os) + if (i.arch.isNotEmpty()) " " + i.arch else ""
    i.cpu?.threads?.takeIf { it > 0 }?.let { bits += "$it threads" }
    if (i.ramMb > 0) bits += wkSize(mbBytes(i.ramMb)) + " RAM"
    for (g in i.gpus) if (g.name.isNotEmpty()) bits += g.name
    return bits.joinToString(" · ")
}

/** Its state in words: the dot never stands alone. */
fun wkStateWord(w: Worker, now: Long): String = when {
    w.revoked -> "Revoked"
    !w.online -> if (w.lastSeenMs > 0) "Offline, last seen " + wkAgo(w.lastSeenMs, now) else "Never connected"
    w.paused -> if (w.pausedBy == "pc") "Paused on the PC" else "Paused"
    w.busy -> "Running a job"
    else -> "Online"
}

/** A PC's row in the list: its dot, its name, the line under it, and at the right its free disk and what Crundi keeps there. */
data class WkRow(val id: String, val dot: DsDotKind, val name: String, val sub: String, val rt: List<String>)

fun wkRow(w: Worker, storage: WorkerStorage?, now: Long): WkRow {
    val rep = storage?.report
    val disk = rep?.disk
    val free: Double? = if (disk != null && disk.total > 0) disk.free else w.info?.disk?.let { mbBytes(it.freeMb) }
    return WkRow(
        w.id, wkDot(w), w.title,
        listOf(wkStateWord(w, now), wkWhat(w)).filter { it.isNotEmpty() }.joinToString(" · "),
        listOf(free?.let { wkSize(it) + " free" } ?: "", rep?.total?.let { "Crundi " + wkSize(it) } ?: ""),
    )
}

// ─── Storage ───

/** One of the worker's own files by what it is, with a capital ("Bundles and tars of pulls and uploads"); its id without. */
fun ownName(x: StorageTemp): String = if (x.what.isEmpty()) x.id else x.what.replaceFirstChar { it.uppercaseChar() }

fun copyName(c: StorageCopy): String = when (c.kind) {
    "clone" -> "Shared clone"
    "jobs" -> "Jobs’ copy"
    else -> c.title.ifEmpty { "Chat " + c.chat.orEmpty().take(8) }
}

fun copyKind(c: StorageCopy): String = when (c.kind) {
    "clone" -> "Git clone, jobs run in it"
    "jobs" -> "Copy for jobs"
    else -> if (c.source == "copy") "Chat copy" else "Chat worktree"
}

fun workWord(c: StorageCopy): String = when (c.work) { "yes" -> "Work not brought back"; "unknown" -> "May hold work"; else -> "No work left here" }
/** The work word is said in --warn. */
fun workWarn(c: StorageCopy): Boolean = c.work == "yes" || c.work == "unknown"

/** Why it is in use, in words, or "". */
fun useWord(c: StorageCopy): String = when {
    c.factory?.alive == true -> "Held by factory run " + c.factory.name.ifEmpty { c.factory.run }
    !c.inUse -> ""
    c.kind == "chat" && c.state == "running" -> "Its chat is running"
    c.kind != "chat" -> "A job is using it"
    else -> "In use"
}

/** The second line of a copy's row (after its work word). */
fun copySub(c: StorageCopy, now: Long): String {
    val bits = mutableListOf(copyKind(c))
    when {
        c.kind == "chat" && !c.known -> bits += "not on the server’s record"
        c.kind == "chat" && c.state == "over" -> bits += "chat over"
        c.kind == "chat" && c.state == "parked" -> bits += "chat parked"
    }
    if (c.usedAt > 0) bits += "used " + wkAgo(c.usedAt, now)
    useWord(c).takeIf { it.isNotEmpty() }?.let { bits += it }
    if (c.kind == "clone" && c.chats > 0) bits += plural(c.chats.toLong(), "chat folder") + " made from it"
    if (c.partial) bits += "not fully measured"
    return bits.joinToString(" · ")
}

data class CopyGroup(val project: String, val copies: List<StorageCopy>, val bytes: Long)

/** Copies by project, the biggest project first; in each the clone, the jobs' copy, then chats, newest first. */
fun copyGroups(report: StorageReport?): List<CopyGroup> {
    val rank = mapOf("clone" to 0, "jobs" to 1, "chat" to 2)
    return report?.copies.orEmpty().groupBy { it.project }.map { (p, cs) ->
        CopyGroup(p, cs.sortedWith(compareBy<StorageCopy> { rank[it.kind] ?: 3 }.thenByDescending { it.usedAt }.thenBy { it.id }), cs.sumOf { it.bytes })
    }.sortedWith(compareByDescending<CopyGroup> { it.bytes }.thenBy { it.project })
}

data class StorageTotals(val copies: Long, val caches: Long, val own: Long, val n: Int)

fun storageTotals(report: StorageReport?): StorageTotals {
    val cs = report?.copies.orEmpty()
    return StorageTotals(cs.sumOf { it.bytes }, cs.sumOf { it.cacheBytes }, report?.temp.orEmpty().sumOf { it.bytes }, cs.size)
}

/** What an act would free: [bytes] from [n] copies, [kept] (finished but holding work or in use) or [skipped] (in use) stay. */
data class StorageEstimate(val bytes: Long, val n: Int, val kept: Int = 0, val skipped: Int = 0, val ids: List<String> = emptyList())

/**
 * Free space: the chats' copies that are over, not in use and hold no work, not used for [days] days (0: any age).
 * The server decides; this is what it would free.
 */
fun freeEstimate(report: StorageReport?, days: Int, now: Long): StorageEstimate {
    var bytes = 0L; var kept = 0
    val ids = mutableListOf<String>()
    for (c in report?.copies.orEmpty()) {
        if (c.kind != "chat" || !c.known || c.state != "over") continue
        if (days > 0 && c.usedAt > 0 && now - c.usedAt < days * DAY) continue
        if (c.inUse || c.factory?.alive == true || c.work != "no") { kept++; continue }
        bytes += c.bytes; ids += c.id
    }
    return StorageEstimate(bytes, ids.size, kept = kept, ids = ids)
}

/** Clearing caches: of the copies named (all of them when [ids] is null), those in use passed by. */
fun cacheEstimate(report: StorageReport?, ids: List<String>?): StorageEstimate {
    var bytes = 0L; var skipped = 0
    val out = mutableListOf<String>()
    for (c in report?.copies.orEmpty()) {
        if (ids != null && c.id !in ids) continue
        if (c.cacheBytes <= 0) continue
        if (c.inUse) { skipped++; continue }
        bytes += c.cacheBytes; out += c.id
    }
    return StorageEstimate(bytes, out.size, skipped = skipped, ids = out)
}

enum class RemoveHow { Safe, Confirm, Blocked }
data class RemoveCheck(val how: RemoveHow, val why: String = "")

/**
 * Whether one copy can be removed, before asking: safe, confirm (by its folder's name: work that was not brought
 * back, or may not have been, or a running chat that is ended first) or blocked with why. [ids]: what else goes in
 * the same cleanup (a clone whose chat folders all go with it is not held by them).
 */
fun removeCheck(c: StorageCopy, report: StorageReport?, ids: List<String>?): RemoveCheck {
    if (c.factory?.alive == true) return RemoveCheck(RemoveHow.Blocked, "A factory run holds this chat: its folder stays until the run is over.")
    val running = c.kind == "chat" && c.state == "running"
    if (c.inUse && !running) return RemoveCheck(
        RemoveHow.Blocked,
        if (c.kind == "chat") "Something is using it now: a pull, a terminal or a job. Wait until it ends, then try again." else "A job of this project is running in it. Wait until it ends, then try again.",
    )
    if (c.kind == "clone") {
        val left = report?.copies.orEmpty().count { x -> x.kind == "chat" && x.project == c.project && x.source != "copy" && x.id !in ids.orEmpty() }
        if (left > 0 || (c.chats > 0 && ids == null)) return RemoveCheck(RemoveHow.Blocked, STORAGE_REFUSED.getValue("has-chats"))
    }
    val ends = if (running) " Its chat is ended first." else ""
    return when {
        c.work == "yes" -> RemoveCheck(RemoveHow.Confirm, c.why.ifEmpty { "It holds work that was not brought back to the server." } + ends)
        c.work == "unknown" -> RemoveCheck(
            RemoveHow.Confirm,
            (if (!c.known) "The server has no record of this chat (it keeps the newest 200), so nobody can tell whether its work was brought back." else c.why.ifEmpty { "The PC cannot tell whether its work was brought back." }) + ends,
        )
        running -> RemoveCheck(RemoveHow.Confirm, "Its chat is running: it is ended first.")
        else -> RemoveCheck(RemoveHow.Safe)
    }
}

/** A refusal in plain words, with what to do. */
val STORAGE_REFUSED = mapOf(
    "in-use" to "It is in use: a chat, a pull, a terminal or a job has it open. End that first, then try again.",
    "work" to "It holds work that was not brought back to the server. Bring the chat’s changes back first, or remove it confirming its folder’s name.",
    "work-unknown" to "It may hold work nobody can vouch for. Remove it confirming its folder’s name if you do not need it.",
    "has-chats" to "Chat folders made from this clone are still on the PC. Remove those first.",
    "not-found" to "It is no longer on the PC. Measure again to see what is there now.",
    "busy" to "The PC is busy with another scan or cleanup. Try again in a moment.",
)
fun storageRefusal(reason: String, error: String = ""): String = STORAGE_REFUSED[reason] ?: error.ifEmpty { "The PC refused it." }

enum class ResultTone { None, Warn, Bad }
data class ResultWords(val ok: Boolean, val tone: ResultTone, val text: String, val freed: Long, val errors: List<String> = emptyList())

/** One result of a cleanup, in words. */
fun resultWords(r: CleanResult): ResultWords = when {
    r.refused.isNotEmpty() -> ResultWords(false, ResultTone.Warn, storageRefusal(r.refused, r.error), 0)
    r.failed > 0 -> ResultWords(
        false, ResultTone.Bad,
        (if (r.action == "caches") "Caches partly cleared: " else "Partly removed: ") + plural(r.failed.toLong(), "file") + " could not be removed (held open?). Close what uses them and try again.",
        r.freed, r.errors,
    )
    !r.ok -> ResultWords(false, ResultTone.Bad, r.error.ifEmpty { "It could not be removed." }, 0)
    else -> ResultWords(true, ResultTone.None, if (r.action == "caches") "Caches cleared" else "Removed", r.freed)
}

/** What the storage section is showing. */
enum class StorageState { NoServer, Revoked, Loading, Error, NeedsUpdate, Offline, Report, Empty }

/** [caps]: the server's capabilities, null while not known (asked as if supported). */
fun storageState(w: Worker, s: WorkerStorage?, caps: Set<String>?): StorageState = when {
    caps != null && "worker-storage" !in caps -> StorageState.NoServer
    w.revoked -> StorageState.Revoked
    s == null -> StorageState.Loading
    s.error.isNotEmpty() && s.report == null -> when {
        s.offline || !w.online -> StorageState.Offline
        s.needsUpdate || (w.online && s.supported == false) -> StorageState.NeedsUpdate
        else -> StorageState.Error
    }
    !w.online -> StorageState.Offline
    s.supported == false || s.needsUpdate -> StorageState.NeedsUpdate
    s.report != null -> StorageState.Report
    else -> StorageState.Empty
}

/** The disk to show: a finished cleanup's when it came after the report, else the report's. */
fun storageDisk(s: WorkerStorage): mv.obitech.crundi.api.model.StorageDisk? {
    val c = s.clean
    if (c != null && c.disk != null && c.state == "done" && mv.obitech.crundi.api.model.timeMs(c.endedAt) > s.reportAtMs) return c.disk
    return s.report?.disk
}

/** "Measured 4 min ago, in 2.1 s. Copies 12 GB, of which caches 5.4 GB; the worker's own files 932 MB." as its parts, figures apart. */
fun measuredParts(s: WorkerStorage, rep: StorageReport, now: Long): List<String> {
    val t = storageTotals(rep)
    val at = wkAgo(s.reportAtMs.takeIf { it > 0 } ?: rep.atMs, now).ifEmpty { "at an unknown time" }
    val took = rep.tookMs?.let { String.format(Locale.ROOT, "%s s", (Math.round(it / 100.0) / 10.0).let { v -> if (v == v.roundToLong().toDouble()) v.roundToLong().toString() else v.toString() }) }
    return listOf("Measured $at" + if (took != null) ", in " else "", took ?: "", ". Copies ", wkSize(t.copies), ", of which caches ", wkSize(t.caches), "; the worker’s own files ", wkSize(t.own), ".")
}

/** The cleanup card's rows: each asked copy (and cache), then what came besides, with its result when it has one. */
data class CleanRow(val id: String, val result: CleanResult?)

fun cleanRows(s: WorkerStorage): List<CleanRow> {
    val c = s.clean ?: return emptyList()
    val res = c.results
    fun find(id: String, action: String) = res.firstOrNull { it.id == id && it.action == action } ?: res.firstOrNull { it.id == id }
    val rows = mutableListOf<CleanRow>()
    val shown = mutableSetOf<String>()
    for (id in c.asked?.copies.orEmpty()) if (shown.add(id)) rows += CleanRow(id, find(id, "delete"))
    for (id in c.asked?.caches?.copies.orEmpty()) if (shown.add(id)) rows += CleanRow(id, find(id, "caches"))
    for (r in res) if (shown.add(r.id)) rows += CleanRow(r.id, r)
    return rows
}

/** A row's name in the cleanup card: the copy's with its folder, or what it was. */
fun cleanRowName(id: String, r: CleanResult?, rep: StorageReport?): String {
    if (r != null && r.title.isNotEmpty()) return r.title
    val x = rep?.copies.orEmpty().firstOrNull { it.id == id }
    return when {
        x != null -> copyName(x) + " (" + x.folder.ifEmpty { id } + ")"
        id.startsWith("temp:") -> "The worker’s own files"
        else -> id
    }
}

/** The cleanup card's head: "Cleaning up" with "1 of 3", or how it ended. */
fun cleanHead(s: WorkerStorage): String {
    val c = s.clean ?: return ""
    val rows = cleanRows(s)
    val bad = rows.count { it.result != null && !resultWords(it.result).ok }
    return when {
        c.running -> "Cleaning up"
        c.state == "failed" -> "The cleanup stopped: " + c.error.ifEmpty { "it did not finish" }
        else -> "Cleanup done: freed " + wkSize(c.freed) + if (bad > 0) ", " + plural(bad.toLong(), "item") + " not removed" else ""
    }
}
fun cleanCount(s: WorkerStorage): String {
    val c = s.clean ?: return ""
    return "${c.results.size} of ${maxOf(cleanRows(s).size, c.results.size)}"
}

/** "Frees 1.5 GB from 2 copies. 1 other finished chat holds work or is in use, and stays." */
fun freeWords(e: StorageEstimate): String {
    if (e.n == 0) return "Nothing to free with this choice."
    val kept = if (e.kept > 0) " " + plural(e.kept.toLong(), "other finished chat") + " hold" + (if (e.kept == 1) "s" else "") + " work or " + (if (e.kept == 1) "is" else "are") + " in use, and stay" + (if (e.kept == 1) "s" else "") + "." else ""
    return "Frees ${wkSize(e.bytes)} from ${plural(e.n.toLong(), "copy", "copies")}.$kept"
}

/** The choices of Free space, and of Only when I am away. */
val FREE_DAYS = listOf(0 to "Any age", 7 to "Not used for 7 days", 14 to "Not used for 14 days", 30 to "Not used for 30 days", 90 to "Not used for 90 days")

fun awayOptions(v: Int): List<Pair<Int, String>> {
    val list = mutableListOf(0 to "Any time", 5 to "After 5 min idle", 10 to "After 10 min idle", 15 to "After 15 min idle", 30 to "After 30 min idle", 60 to "After 1 h idle", 120 to "After 2 h idle", 240 to "After 4 h idle")
    if (v > 0 && list.none { it.first == v }) list += v to "After $v min idle"
    return list.sortedBy { it.first }
}

/** The figures of a PC, each only when known: the web's list, as keys and values. */
fun wkFigures(w: Worker): List<Pair<String, String>> {
    val i = w.info
    val out = mutableListOf<Pair<String, String>>()
    fun add(k: String, v: String) { if (v.isNotEmpty()) out += k to v }
    add("Runs as", (WK_KIND[w.kind] ?: w.kind) + if (w.version.isNotEmpty()) " " + w.version else "")
    if (i != null) {
        add("System", if (i.os.isNotEmpty()) listOf(wkOs(i.os), i.osVersion, i.arch).filter { it.isNotEmpty() }.joinToString(" ") else "")
        add("CPU", i.cpu?.let { c -> listOf(c.model, if (c.threads > 0) "${c.threads} threads" else "").filter { it.isNotEmpty() }.joinToString(", ") } ?: "")
        add("Memory", if (i.ramMb > 0) wkSize(mbBytes(i.ramMb)) + if (i.ramFreeMb > 0) ", " + wkSize(mbBytes(i.ramFreeMb)) + " free" else "" else "")
        add("GPU", i.gpus.joinToString(", ") { g -> g.name.ifEmpty { g.vendor } + (g.vramMb?.takeIf { it > 0 }?.let { " (" + wkSize(mbBytes(it)) + ")" } ?: "") }.ifEmpty { "None found" })
        add("Free disk", i.disk?.let { d -> wkSize(mbBytes(d.freeMb)) + if (d.totalMb > 0) " of " + wkSize(mbBytes(d.totalMb)) else "" } ?: "")
        add("Work folder", i.workDir)
        add("Load", i.load?.joinToString(" ") { String.format(Locale.ROOT, "%.2f", it) } ?: "")
        add("Power", when (i.onBattery) { true -> "On battery"; false -> "Plugged in"; null -> "" })
        add("Claude", when (i.claudeLoggedIn) { true -> "Signed in"; false -> "Not signed in"; null -> "" })
        add("Host name", i.hostname)
    }
    if (w.createdMs > 0) add("Joined", wkDay(w.createdMs))
    return out
}
