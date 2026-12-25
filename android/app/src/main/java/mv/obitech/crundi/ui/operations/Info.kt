package mv.obitech.crundi.ui.operations

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CompletableDeferred
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.bool
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.long
import mv.obitech.crundi.api.model.CollabCreated
import mv.obitech.crundi.api.model.CollabInvite
import mv.obitech.crundi.api.model.Collaborators
import mv.obitech.crundi.api.model.DockerForward
import mv.obitech.crundi.api.model.Forward
import mv.obitech.crundi.api.model.HostInfo
import mv.obitech.crundi.api.model.MaintenanceTask
import mv.obitech.crundi.api.model.NewForward
import mv.obitech.crundi.api.model.Project
import mv.obitech.crundi.api.model.SandboxStatus
import mv.obitech.crundi.api.model.ServerLog
import mv.obitech.crundi.api.model.Stats
import mv.obitech.crundi.api.model.SystemStats
import mv.obitech.crundi.api.model.Tunnels
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.ds.DsFormLeave
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionMenu
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsAskFile
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsBarMeta
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyValue
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMeterLine
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsOutLine
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.ds.dsEdge
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

/*
 * The Info tab (spec 7c 3.12), as the web's crundi-info.js: Now (the machine's tiles), This server, Reclaim space,
 * Collaborators, Forwards (Forwards.kt) and the Log, which opens on a page of its own. From 1100 two columns, Now
 * and the Log at the left; under that one column, the Log last. Each section loads and fails on its own, so one that
 * cannot be read never hides the rest; a poll (the figures, every 2 s while shown) keeps what is drawn.
 */

/** Info's own sizes, number for number with the web's info.css. */
object InfoDimens {
    /** From this wide (the panel's own width) two columns. */
    val TwoFrom = 1100.dp
    val TwoMax = 1440.dp
    val TilePad = DsDimens.S3
    val TileLine = 28.dp
    /** A sparkline's stroke (1.1: 1.5, no fill). */
    val LineW = 1.5.dp
    val Cores = 20.dp
    val CoreMax = 12.dp
    val CoreGap = DsDimens.S05
    val CoreShape = RoundedCornerShape(2.dp)
    /** A tile's figure on the phone (18 wider). */
    val TileValuePhone = 15.sp
    /** The projects to pick in the invite form: a list of its own that scrolls. */
    val PickMax = 220.dp
    /** A line's top is 23 of 24 in the web's viewBox, its span 22. */
    const val LINE_BASE = 23f / 24f
    const val LINE_SPAN = 22f / 24f
    /** Past these a meter and a line take --warn and --bad; under them they are the plain grey. */
    const val WARN_AT = 60.0
    const val BAD_AT = 85.0
    /** Traffic samples kept for its line. */
    const val NET_KEEP = 60
}

/** Where Info opens: at its Forwards (the old Forwards screen's links), or on the Log's own page. */
enum class InfoJump { Forwards, Log }

// ─── The web's helpers (collabTimeLeft, fmtTok, parseTok, lasts, system) ───

object CollabFmt {
    /** "3 days left", "5 hours left", "12 minutes left", "expired". */
    fun timeLeft(expiresAt: Long, now: Long): String {
        val left = expiresAt - now
        if (left <= 0) return "expired"
        val d = left / 86_400_000
        if (d >= 1) return "$d ${if (d == 1L) "day" else "days"} left"
        val h = left / 3_600_000
        if (h >= 1) return "$h ${if (h == 1L) "hour" else "hours"} left"
        val m = maxOf(1L, Math.round(left / 60_000.0))
        return "$m ${if (m == 1L) "minute" else "minutes"} left"
    }

    /** What a row says at its end: "Revoked", "Ended", or the time left (under an hour in minutes, never rounded up). */
    fun left(c: CollabInvite, now: Long): String = when {
        c.revoked -> "Revoked"
        c.expiresAt in 1..now || c.expired -> "Ended"
        else -> timeLeft(c.expiresAt, now)
    }

    /** 2400000 -> "2.4M", 412000 -> "412k". */
    fun tokens(n: Long): String = when {
        n >= 1_000_000 -> (Math.round(n / 100_000.0) / 10.0).let { if (it == Math.floor(it)) it.toLong().toString() else it.toString() } + "M"
        n >= 1_000 -> "${Math.round(n / 1000.0)}k"
        else -> n.toString()
    }

    /** "2M", "500k", "1,500,000" -> tokens; null when it is not a number. */
    fun parseTokens(raw: String): Long? {
        val m = Regex("^(\\d+(?:\\.\\d+)?)\\s*([km]?)$").find(raw.trim().lowercase().replace(",", "")) ?: return null
        val n = m.groupValues[1].toDouble() * when (m.groupValues[2]) { "m" -> 1e6; "k" -> 1e3; else -> 1.0 }
        return Math.round(n)
    }

    /** One person per Telegram name, or per name for passcode-only access, as the web groups them. */
    fun people(list: List<CollabInvite>): List<List<CollabInvite>> =
        list.groupBy { if (it.telegram.isNotEmpty()) "tg:" + it.telegram else "pc:" + it.name.lowercase() }.values.toList()

    /** The person's line: "@aisha_m · 412k of 2M tokens", ", limit reached" once it is. */
    fun personLine(rows: List<CollabInvite>): String {
        val first = rows.first()
        val used = rows.sumOf { it.tokensUsed }
        val lim = rows.maxOf { it.tokenLimit }
        return (if (first.telegram.isNotEmpty()) "@${first.telegram}" else "Passcode only") + " · " + tokens(used) +
            (if (lim > 0) " of ${tokens(lim)}" else "") + " tokens" + if (lim > 0 && used >= lim) ", limit reached" else ""
    }

    /** "Wed 30 Dec, 14:00": the day access ends, on a 24-hour clock. */
    fun ends(ms: Long, zone: ZoneId = ZoneId.systemDefault()): String =
        DateTimeFormatter.ofPattern("EEE d MMM, HH:mm", Locale.ENGLISH).format(Instant.ofEpochMilli(ms).atZone(zone))

    /** "7 days" or "12 hours" as hours; the most is a year. */
    fun hours(amount: String, unitHours: Boolean): Int? = amount.trim().toIntOrNull()?.takeIf { it >= 1 }?.let { if (unitHours) it else it * 24 }

    /** What is wrong with how long it lasts, or null. */
    fun lastsError(amount: String, unitHours: Boolean): String? {
        val h = hours(amount, unitHours) ?: return "At least 1 ${if (unitHours) "hour" else "day"}"
        return if (h > YEAR_HOURS) "At most 365 days" else null
    }

    const val YEAR_HOURS = 8760
}

object InfoFmt {
    /** "14 d 3 h", "3 h 12 min", "12 min" (the web's lasts). */
    fun lasts(sec: Double): String {
        val s = sec.toLong()
        val d = s / 86400; val h = (s % 86400) / 3600; val m = (s % 3600) / 60
        return if (d > 0) "$d d $h h" else if (h > 0) "$h h $m min" else "$m min"
    }

    fun count(n: Int, one: String, many: String = one + "s") = "$n ${if (n == 1) one else many}"

    /** "Linux 6.8.0-147-generic x64". */
    fun system(h: HostInfo): String =
        listOf(mapOf("linux" to "Linux", "win32" to "Windows", "darwin" to "macOS")[h.platform] ?: h.platform, h.release, h.arch).filter { it.isNotEmpty() }.joinToString(" ")

    /** "4 cores, AMD EPYC". */
    fun processor(h: HostInfo): String = listOf(if (h.cores > 0) count(h.cores, "core") else "", h.cpuModel).filter { it.isNotEmpty() }.joinToString(", ")

    /** A share past 60 % is --warn, past 85 % --bad; under that null: the plain grey. */
    fun tone(pct: Double?): Color? = when {
        pct == null -> null
        pct >= InfoDimens.BAD_AT -> DsColors.Bad
        pct >= InfoDimens.WARN_AT -> DsColors.Warn
        else -> null
    }

    private val clock = DateTimeFormatter.ofPattern("HH:mm:ss")

    /** A log line as shown: "14:02:11  [chat] …", a 24-hour clock as every time in Crundi. */
    fun logLine(l: ServerLog, zone: ZoneId = ZoneId.systemDefault()): String = clock.format(Instant.ofEpochMilli(l.time).atZone(zone)) + "  " + l.text

    /** The log's lines: errors in --bad, warnings in --warn. */
    fun logLines(logs: List<ServerLog>, zone: ZoneId = ZoneId.systemDefault()): List<DsOutLine> = logs.map { l ->
        val text = logLine(l, zone)
        when (l.level) {
            "error" -> DsOutLine(text, bad = true)
            "warn" -> DsOutLine(buildAnnotatedString { withStyle(SpanStyle(color = DsColors.Warn)) { append(text) } })
            else -> DsOutLine(text)
        }
    }

    /** A reclaim task can run now and has something to free (names count as much as bytes: containers free little). */
    fun canReclaim(t: MaintenanceTask): Boolean = t.available && (t.bytes > 0 || t.details.isNotEmpty())

    /** The line under a task: what it removes by name, or why it cannot run; null for a task with only bytes. */
    fun reclaimNote(t: MaintenanceTask): String? = when {
        t.details.isNotEmpty() -> "Will remove: " + t.details.joinToString(", ")
        !canReclaim(t) -> if (t.available) "Nothing to remove" else t.reason.ifEmpty { "It cannot run here" }
        else -> null
    }

    /** What all the tasks that can run would free. */
    fun reclaimTotal(tasks: List<MaintenanceTask>): Long = tasks.filter { it.available }.sumOf { it.bytes }
}

/** One fact of This server: the web's kv rows. [copy]: what Copy takes (an address, a path); [words] in Geist, not mono. */
@Immutable
data class InfoKv(val key: String, val value: String, val copy: String? = null, val words: Boolean = false, val href: String? = null)

/** This server's facts, in the web's order: the project (with one), the tunnel, the addresses, the machine. */
fun serverRows(project: InfoProject?, tunnel: Tunnels?, sys: SystemStats?): List<InfoKv> {
    val rows = ArrayList<InfoKv>()
    project?.let { p ->
        rows += InfoKv("Project", p.project.label, words = true)
        rows += InfoKv("Alias", p.project.alias)
        if (p.project.path.isNotEmpty()) rows += InfoKv("Path", p.project.path, copy = p.project.path)
        rows += InfoKv("Claude", if (p.chats > 0) InfoFmt.count(p.chats, "chat") else "Not started", words = true)
        rows += InfoKv("Services", if (p.services > 0) "${p.running} of ${p.services} running" else "None", words = true)
    }
    tunnel?.let { t ->
        val up = t.tunnels.values.any { it.status == "active" }
        rows += InfoKv("Tunnel", if (up) "Connected" else if (t.tunnels.isNotEmpty()) "Connecting" else "Not set up", words = true)
        t.tunnelUrl?.takeIf { it.isNotEmpty() }?.let { rows += InfoKv("Address", it, copy = it, href = it) }
        // Set in Cloudflare, not here, and it has to be this port: what a "Bad gateway" is checked against.
        if (t.named && t.target.isNotEmpty()) rows += InfoKv("Cloudflare service", "HTTP → ${t.target}", copy = t.target)
    }
    sys?.let { s ->
        for (i in s.interfaces) {
            val a = i.addresses.map { it.address }
            if (a.isNotEmpty()) rows += InfoKv("Network ${i.name}", a.joinToString("  "), copy = a.first())
        }
        if (s.host.hostname.isNotEmpty()) {
            rows += InfoKv("Host", s.host.hostname, copy = s.host.hostname)
            rows += InfoKv("System", InfoFmt.system(s.host), words = true)
            rows += InfoKv("Processor", InfoFmt.processor(s.host), words = true)
            rows += InfoKv("Crundi", "Up ${InfoFmt.lasts(s.processUptimeSec)}, ${Fmt.bytes(s.processRssBytes)}", words = true)
        }
    }
    return rows
}

// ─── What the server answers for a merge and for setting up Git ───

/** POST /api/collaborators mergePreview: their branch against the project's, and what would conflict. */
@Immutable
data class MergePreview(val clean: Boolean, val commits: Int, val target: String, val branch: String, val conflicts: List<String> = emptyList())

fun mergePreviewOf(j: JsonObject): MergePreview = MergePreview(
    clean = j.bool("clean") ?: false, commits = (j.long("commits") ?: 0).toInt(), target = j.str("target").orEmpty().ifEmpty { "HEAD" },
    branch = j.str("branch").orEmpty(), conflicts = j.strings("conflicts"),
)

/** POST /api/collaborators gitPreview: what the first commit of a project that is not a repository would take in. */
@Immutable
data class GitSetup(
    val alreadyGit: Boolean = false, val files: Int = 0, val bytes: Long = 0, val truncated: Boolean = false,
    /** Would be committed and look private: path and why. */
    val risky: List<Pair<String, String>> = emptyList(),
    /** Look private, kept out by the .gitignore. */
    val excluded: List<Pair<String, String>> = emptyList(),
    val ignoring: List<String> = emptyList(),
    val wouldWriteIgnore: Boolean = false,
)

fun gitSetupOf(j: JsonObject): GitSetup {
    fun pairs(k: String) = (j[k] as? JsonArray).orEmpty().mapNotNull { e -> (e as? JsonObject)?.let { (it.str("path").orEmpty()) to it.str("why").orEmpty() } }
    return GitSetup(
        alreadyGit = j.bool("alreadyGit") ?: false, files = (j.long("files") ?: 0).toInt(), bytes = j.long("bytes") ?: 0, truncated = j.bool("truncated") ?: false,
        risky = pairs("risky"), excluded = pairs("excluded"), ignoring = j.strings("ignoring"), wouldWriteIgnore = j.bool("wouldWriteIgnore") ?: false,
    )
}

/** The project a create could not share because it is not a repository (only one is offered to set up, as the web does). */
fun needsGitOf(body: JsonObject?): List<String> = body?.strings("needsGit").orEmpty()

private fun JsonObject.strings(k: String): List<String> = (this[k] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull }

// ─── The questions, word for word (pictures and tests read them here) ───

object InfoAsks {
    const val REMOVE_WORDS = "Their access ends and their working copy is deleted: what they did not commit is lost. Commits not merged yet stay on their branch."

    fun revoke(c: CollabInvite, project: String) = DsAskSpec(
        "Revoke ${c.name} in $project?", "They lose access now and their chats there close. Their working copy and branch stay, and you can restore the access.",
        confirm = "Revoke", danger = true,
    )

    fun remove(c: CollabInvite, project: String) = DsAskSpec("Remove ${c.name} from $project?", REMOVE_WORDS, confirm = "Remove", danger = true)

    fun reissue(c: CollabInvite) = DsAskSpec("Make a new passcode for ${c.name}?", "The one they have stops working.", confirm = "New passcode")

    fun resetCount(c: CollabInvite) = DsAskSpec("Reset the count for ${c.name}?", "Their tokens are counted from 0 again.", confirm = "Reset")

    val sandbox = DsAskSpec(
        "Set up the sandbox?",
        "It installs bubblewrap and socat on this server with sudo, and adds an AppArmor profile that lets bubblewrap make sandboxes. Collaborators’ shells then stay in their own working copy.",
        confirm = "Set up",
    )

    fun merge(c: CollabInvite, project: String, p: MergePreview) = DsAskSpec(
        "Merge ${c.name} into ${p.target}?", "${InfoFmt.count(p.commits, "commit")} from ${p.branch.ifEmpty { c.branch.ifEmpty { "their branch" } }} in $project.",
        confirm = "Merge", conflicts = if (p.clean) emptyList() else p.conflicts,
    )

    /** Said over the merge question when it would conflict. */
    fun mergeBlocked(p: MergePreview): String? = if (p.clean) null else "It cannot be merged yet. Ask them to rebase onto ${p.target} and settle these first"

    fun git(project: String, g: GitSetup): DsAskSpec {
        val out = g.excluded.map { "${it.first} (${it.second})" }
        return DsAskSpec(
            "Set up Git in $project?",
            "A collaborator works on a branch of their own, so the project needs Git. The first commit has what is in the folder now: " +
                (if (g.truncated) "over 20,000 files" else InfoFmt.count(g.files, "file")) + ", " + Fmt.bytes(g.bytes) + "." +
                if (g.risky.isNotEmpty()) " These look private and would be committed. Move or delete them first if you do not want that:" else "",
            note = listOfNotNull(
                if (out.isNotEmpty()) "Kept out of Git: " + out.joinToString(", ") + "." else null,
                if (g.ignoring.isNotEmpty()) "Folders left out: " + g.ignoring.joinToString(", ") + "." else null,
                if (g.wouldWriteIgnore) "A .gitignore is written first, so dependencies, build output and secrets stay out." else "It has a .gitignore, so Git decides what goes in.",
            ).joinToString(" "),
            confirm = "Set up Git and share",
            files = g.risky.map { DsAskFile(it.first, size = it.second) },
        )
    }

    fun reclaim(t: MaintenanceTask) = DsAskSpec(
        (if (t.danger) "Remove " else "Clear ") + t.label.replaceFirstChar { it.lowercaseChar() } + "?",
        t.description + if (t.elevated) " It runs as root." else "",
        confirm = if (t.danger) "Remove" else "Clear", danger = t.danger, files = t.details.map { DsAskFile(it) },
    )

    fun removeForward(f: Forward) = DsAskSpec("Remove ${f.host}?", "Its address stops working. What runs on port ${f.port} is not touched.", confirm = "Remove", danger = true)
}

// ─── State ───

/** The project block: what This server says of it. */
data class InfoProject(
    val project: Project,
    /** A Claude terminal or chat is open in it (not parked). */
    val active: Boolean,
    val services: Int,
    val running: Int,
    /** The chats open in it. */
    val chats: Int = if (active) 1 else 0,
)

/** The passcode, shown once after creating access or asking for a new one. */
data class PasscodeShown(val name: String, val passcode: String, val projects: List<String> = emptyList(), val endsAt: Long = 0, val title: String? = null)

/** A new invitation, as the web's invite form sends it. */
data class CollabRequest(val name: String, val telegram: String, val projects: List<String>, val hours: Int, val tokenLimit: Long)

/** The merge question, with the server's preview. */
data class MergeAsk(val invite: CollabInvite, val preview: MergePreview)

/** Setting up Git in [alias] before it is shared: asked over the invite form, which waits for [answer]. */
class GitAsk(val alias: String, val setup: GitSetup, val answer: CompletableDeferred<Boolean> = CompletableDeferred())

/** One traffic sample: the server keeps no history of it, so each poll's is kept here. */
data class NetSample(val at: Long, val rx: Double, val tx: Double)

data class InfoState(
    val project: InfoProject? = null,
    val stats: Load<Stats> = Load.Loading,
    val net: List<NetSample> = emptyList(),
    val tasks: Load<List<MaintenanceTask>> = Load.Loading,
    val collab: Load<Collaborators> = Load.Loading,
    val tunnel: Load<Tunnels> = Load.Loading,
    val logs: Load<List<ServerLog>> = Load.Loading,
    val forwards: Load<List<Forward>> = Load.Loading,
    /** What is behind each forward (from Docker), by host; empty without Docker. */
    val behind: Map<String, DockerForward> = emptyMap(),
    /** The subdomains' domain, or "" without; why a subdomain cannot be made. */
    val domain: String = "",
    val subdomains: Boolean = false,
    val subdomainWhy: String? = null,
    /** Every project, for the forms. */
    val projects: List<Project> = emptyList(),
    /** Where a collaborator signs in (this server). */
    val signInUrl: String = "",
    val passcode: PasscodeShown? = null,
    /** The invite form is open. */
    val inviting: Boolean = false,
    val merge: MergeAsk? = null,
    val git: GitAsk? = null,
    val busy: String? = null,
    val note: Actions.Note? = null,
    val now: Long = System.currentTimeMillis(),
) {
    /** A project's name ("Faruhaan.com"), or its alias where it is not known. */
    fun projectName(alias: String): String = projects.firstOrNull { it.alias.equals(alias, true) }?.label ?: alias
}

class InfoEvents(
    val onRetryServer: () -> Unit = {},
    val onRetryStats: () -> Unit = {},
    val onRetryTasks: () -> Unit = {},
    val onRetryCollab: () -> Unit = {},
    val onRetryForwards: () -> Unit = {},
    val onRunTask: (MaintenanceTask) -> Unit = {},
    val onOpenInvite: () -> Unit = {},
    val onCloseInvite: () -> Unit = {},
    /** The forms wait for the ones that are suspend: each throws when it was refused. */
    val onInvite: suspend (CollabRequest) -> Unit = {},
    val onAnswerGit: (Boolean) -> Unit = {},
    val onSandboxSetup: () -> Unit = {},
    val onReissue: (CollabInvite) -> Unit = {},
    val onSetLimit: suspend (CollabInvite, Long) -> Unit = { _, _ -> },
    val onResetUsage: (CollabInvite) -> Unit = {},
    val onRemoveSite: (CollabInvite, String) -> Unit = { _, _ -> },
    val onExtend: suspend (CollabInvite, Int) -> Unit = { _, _ -> },
    val onMergePreview: (CollabInvite) -> Unit = {},
    val onMerge: (CollabInvite) -> Unit = {},
    val onCloseMerge: () -> Unit = {},
    val onRevoke: (CollabInvite) -> Unit = {},
    val onRestore: (CollabInvite) -> Unit = {},
    val onRemove: (CollabInvite) -> Unit = {},
    val onClosePasscode: () -> Unit = {},
    val onAddForward: suspend (NewForward, Boolean) -> Unit = { _, _ -> },
    val onRemoveForward: (Forward) -> Unit = {},
    val onWatch: (Forward, Boolean) -> Unit = { _, _ -> },
    val onForwardProject: (Forward, String) -> Unit = { _, _ -> },
    val onCopy: (String) -> Unit = {},
    val onOpenUrl: (String) -> Unit = {},
    val onCloseNote: () -> Unit = {},
)

// ─── Route ───

/**
 * Info, with what it reads: the machine every 2 s while shown (PollWhileShown), the rest once and after each change,
 * the log as it comes. [jump] opens it at its Forwards or on the Log's page; [onBack] gives the bar a Back (Info
 * opened from another page: This machine in Settings).
 */
@Composable
fun InfoRoute(jump: InfoJump? = null, onBack: (() -> Unit)? = null) {
    val app = LocalAppServices.current
    val api = app.api
    val host = LocalHost.current
    val clip = LocalClipboardManager.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val live by api.events.state.collectAsStateWithLifecycle(initialValue = null)
    val actions = rememberActions()
    val stats = rememberLoad { api.system.stats() }
    val tasks = rememberLoad(what = "what can be reclaimed") { api.system.maintenance() }
    val collab = rememberLoad(what = "the collaborators") { api.collaborators.list() }
    val tunnel = rememberLoad { api.services.tunnels() }
    val forwards = rememberLoad(what = "the forwards") { api.forwards.list() }
    val options = rememberLoad { runCatching { api.forwards.options() }.getOrNull() }
    // What is behind each forward; without Docker (or an older server) nothing is said and nothing is grouped.
    val behind = rememberLoad { runCatching { api.docker.forwards() }.getOrDefault(emptyList()) }
    val backlog = rememberLoad { api.system.logs() }
    val liveLogs = remember { mutableStateListOf<ServerLog>() }
    val net = remember { mutableStateListOf<NetSample>() }
    var passcode by remember { mutableStateOf<PasscodeShown?>(null) }
    var inviting by remember { mutableStateOf(false) }
    var merge by remember { mutableStateOf<MergeAsk?>(null) }
    var git by remember { mutableStateOf<GitAsk?>(null) }
    // The machine every 2 s, only while on screen with the app in front (1.3).
    PollWhileShown(2000) { stats.reload() }
    LaunchedEffect(Unit) { api.serverLogs().collect { liveLogs += it; if (liveLogs.size > 500) liveLogs.removeRange(0, liveLogs.size - 500) } }
    val sys = stats.value.valueOrNull?.system
    LaunchedEffect(sys?.at) {
        val s = sys ?: return@LaunchedEffect
        val rx = s.net.rxPerSec ?: return@LaunchedEffect
        if (net.lastOrNull()?.at == s.at) return@LaunchedEffect
        net += NetSample(s.at, rx, s.net.txPerSec ?: 0.0)
        if (net.size > InfoDimens.NET_KEEP) net.removeAt(0)
    }

    val st = live
    val projects = st?.projects.orEmpty()
    val project = shell.currentProject?.let { a -> projects.firstOrNull { it.alias.equals(a, true) } }?.let { p ->
        val svcs = st!!.servicesOf(p.alias)
        val chats = st.terminals.count { it.project.equals(p.alias, true) && !it.isParked }
        InfoProject(p, chats > 0, svcs.size, svcs.count { it.status == "running" }, chats)
    }
    val server = shell.serverHost.let { if (it.isEmpty() || it.startsWith("http")) it else "https://$it" }
    val opts = options.value.valueOrNull
    val sub = opts?.choices?.firstOrNull { it.id == "subdomain" }
    fun name(alias: String) = projects.firstOrNull { it.alias.equals(alias, true) }?.label ?: alias
    val reloadForwards = { forwards.reload(); behind.reload() }

    fun shown(r: CollabRequest, made: CollabCreated) {
        if (made.failed.isNotEmpty()) actions.note = Actions.Note(made.failed.joinToString("; ") { (it as? JsonPrimitive)?.contentOrNull ?: it.toString() }, true)
        if (made.passcode.isNotEmpty()) passcode = PasscodeShown(r.name, made.passcode, made.collaborators.map { name(it.project) }, made.collaborators.firstOrNull()?.expiresAt ?: 0)
        else if (made.failed.isEmpty()) actions.note = Actions.Note("Added to the access they have. Their passcode is unchanged", false)
    }
    suspend fun create(r: CollabRequest) = api.collaborators.create(r.name, r.projects, hours = r.hours, telegram = r.telegram.ifEmpty { null }, tokenLimit = r.tokenLimit.takeIf { it > 0 })

    InfoScreen(
        InfoState(
            project = project,
            stats = stats.value,
            net = net.toList(),
            tasks = tasks.value,
            collab = collab.value,
            tunnel = tunnel.value,
            logs = when (val b = backlog.value) {
                is Load.Ready -> { val last = b.value.lastOrNull()?.time ?: 0; Load.Ready(b.value + liveLogs.filter { it.time > last }) }
                else -> b
            },
            forwards = when (val l = forwards.value) { is Load.Ready -> Load.Ready(l.value.forwards); is Load.Failed -> l; Load.Loading -> Load.Loading },
            behind = behind.value.valueOrNull.orEmpty().associateBy { it.host },
            domain = sub?.suggestedDomain?.ifEmpty { null } ?: opts?.domain?.ifEmpty { null } ?: forwards.value.valueOrNull?.domain.orEmpty(),
            subdomains = sub?.available == true,
            subdomainWhy = if (options.value is Load.Ready) subdomainWhy(opts) else null,
            projects = projects,
            signInUrl = server,
            passcode = passcode,
            inviting = inviting,
            merge = merge,
            git = git,
            busy = actions.busy,
            note = actions.note,
        ),
        InfoEvents(
            onRetryServer = { stats.reload(); tunnel.reload() },
            onRetryStats = stats::reload,
            onRetryTasks = tasks::reload,
            onRetryCollab = collab::reload,
            onRetryForwards = reloadForwards,
            onRunTask = { t ->
                actions.run(t.id, after = { tasks.reload(); stats.reload() }) {
                    val freed = api.system.runMaintenance(t.id)
                    actions.note = Actions.Note(if (freed > 0) "Freed ${Fmt.bytes(freed)}" else "Done", false)
                }
            },
            onOpenInvite = { inviting = true },
            onCloseInvite = { inviting = false },
            onInvite = { r ->
                val made = try { create(r) } catch (e: ApiException) {
                    // One project that is no repository yet is offered, not only refused.
                    val alias = needsGitOf(e.body).singleOrNull() ?: throw e
                    val g = gitSetupOf(api.collaborators.gitPreview(alias))
                    if (g.alreadyGit) create(r)
                    else {
                        val ask = GitAsk(alias, g)
                        git = ask
                        val yes = try { ask.answer.await() } finally { git = null }
                        if (yes) { api.collaborators.initGit(alias); create(r) } else null
                    }
                }
                // Left at the question: the form is there again, with every word. Else it closes before the passcode shows.
                if (made != null) { inviting = false; shown(r, made); collab.reload() }
            },
            onAnswerGit = { yes -> git?.answer?.complete(yes) },
            onSandboxSetup = { actions.run("sandbox", "The sandbox is ready", collab::reload) { api.collaborators.setupSandbox() } },
            onReissue = { c ->
                actions.run(c.id, after = collab::reload) {
                    val code = api.collaborators.reissue(c.id)
                    // Their projects and when their access ends, as a new invite says them.
                    val mine = collab.value.valueOrNull?.collaborators.orEmpty().filter { it.name == c.name && !it.revoked }
                    passcode = PasscodeShown(c.name, code, mine.map { name(it.project) }, c.expiresAt, title = "New passcode for ${c.name}")
                }
            },
            onSetLimit = { c, n ->
                api.collaborators.setLimit(c.id, n)
                actions.note = Actions.Note(if (n > 0) "${c.name} can use ${CollabFmt.tokens(n)} tokens" else "${c.name} has no limit", false)
                collab.reload()
            },
            onResetUsage = { c -> actions.run(c.id, "${c.name}’s tokens are counted from 0", collab::reload) { api.collaborators.resetUsage(c.id) } },
            onRemoveSite = { c, site -> actions.run(c.id, "$site removed. Their next chat asks for it again", collab::reload) { api.collaborators.removeDomain(c.id, site) } },
            onExtend = { c, h ->
                api.collaborators.update(c.id, mapOf("hours" to h))
                actions.note = Actions.Note("${c.name} has access to ${name(c.project)} until ${CollabFmt.ends(System.currentTimeMillis() + h * 3_600_000L)}", false)
                collab.reload()
            },
            onMergePreview = { c ->
                actions.run(c.id) {
                    val p = mergePreviewOf(api.collaborators.mergePreview(c.id))
                    if (p.clean && p.commits == 0) actions.note = Actions.Note("${c.name} has no new commits to merge", false) else merge = MergeAsk(c, p)
                }
            },
            onMerge = { c ->
                merge = null
                actions.run(c.id, after = collab::reload) {
                    val d = api.collaborators.merge(c.id)
                    actions.note = Actions.Note("Merged ${d.str("merged") ?: c.branch} into ${d.str("into") ?: "the project"}", false)
                }
            },
            onCloseMerge = { merge = null },
            onRevoke = { c -> actions.run(c.id, "${c.name} no longer has access to ${name(c.project)}", collab::reload) { api.collaborators.revoke(c.id) } },
            onRestore = { c -> actions.run(c.id, "${c.name} has access to ${name(c.project)} again", collab::reload) { api.collaborators.update(c.id, mapOf("revoked" to false)) } },
            onRemove = { c -> actions.run(c.id, "Removed ${c.name} from ${name(c.project)}", collab::reload) { api.collaborators.remove(c.id) } },
            onClosePasscode = { passcode = null },
            onAddForward = { f, watch ->
                // A collaborator's public forward goes to the owner first: a notice, not an error.
                actions.orSentToOwner {
                    val made = api.forwards.add(f)
                    actions.note = Actions.Note("Forward ready: ${made.url}", false)
                    if (watch) try { api.forwards.setWatch(made.host, true) } catch (e: ApiException) {
                        // It is there: refusing the form would add it twice.
                        actions.note = Actions.Note("Forward ready: ${made.url}. It is not watched: ${errorText(e)}", true)
                    }
                }
                reloadForwards()
            },
            onRemoveForward = { f -> actions.run(f.host, "Removed ${f.host}", reloadForwards) { api.forwards.remove(f.host) } },
            onWatch = { f, on -> actions.run(f.host, if (on) "You will be warned when ${f.host} goes down" else "No longer watching ${f.host}", reloadForwards) { api.forwards.setWatch(f.host, on) } },
            onForwardProject = { f, p -> actions.run(f.host, if (p.isEmpty()) "${f.host} is not linked to a project" else "${f.host} now serves ${name(p)}", reloadForwards) { api.forwards.setProject(f.host, p) } },
            onCopy = { t -> clip.setText(AnnotatedString(t)); actions.note = Actions.Note("Copied", false) },
            onOpenUrl = host::openExternal,
            onCloseNote = actions::clear,
        ),
        jump = jump,
        onBack = onBack,
    )
}

// ─── Screen ───

@Composable
fun InfoScreen(state: InfoState, events: InfoEvents = InfoEvents(), jump: InfoJump? = null, onBack: (() -> Unit)? = null) = DsTheme {
    var logOpen by rememberSaveable { mutableStateOf(jump == InfoJump.Log) }
    val phone = dsPhone()
    Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
        if (logOpen) {
            BackHandler { logOpen = false }
            LogPage(state.logs, onBack = { logOpen = false })
        } else Column(Modifier.fillMaxSize()) {
            val up = state.stats.valueOrNull?.system?.uptimeSec?.takeIf { it > 0 }
            DsPageBar(
                // On a wide screen the tabs are beside it: nothing to go back to.
                "Info", onBack = onBack.takeIf { phone }, phone = phone,
                left = if (up != null) { { DsBarMeta { Text("Up " + InfoFmt.lasts(up)) } } } else null,
            )
            state.note?.let { n ->
                DsAlertLine(
                    if (n.error) DsAlertTone.Bad else DsAlertTone.Done, n.text, Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
                    actionLabel = "Close", onAction = events.onCloseNote,
                )
            }
            InfoPage(state, events, jump, phone, onOpenLog = { logOpen = true })
        }
    }
    if (state.inviting) {
        val send = rememberFormSend()
        FormDialog("Invite someone", events.onCloseInvite, send.busy) { leave ->
            InviteForm(state.projects, state.project?.project?.alias, sandboxOk = state.collab.valueOrNull?.sandbox?.ok == true, now = state.now,
                onCancel = leave, onCreate = events.onInvite, send = send)
        }
    }
    state.passcode?.let { p ->
        DsDialog(events.onClosePasscode, p.title ?: "Access for ${p.name}", description = "Send these to them however you like.", closeButton = false) {
            PasscodeCard(p, state.signInUrl, events)
        }
    }
    state.merge?.let { m ->
        DsAsk(InfoAsks.merge(m.invite, state.projectName(m.invite.project), m.preview), onOk = { events.onMerge(m.invite) }, onCancel = events.onCloseMerge,
            error = InfoAsks.mergeBlocked(m.preview), icon = "git-merge")
    }
    state.git?.let { g ->
        DsAsk(InfoAsks.git(state.projectName(g.alias), g.setup), onOk = { events.onAnswerGit(true) }, onCancel = { events.onAnswerGit(false) }, icon = "git-branch")
    }
}

/** The sections, in one column or two; opened at the Forwards with [jump]. */
@Composable
private fun InfoPage(state: InfoState, events: InfoEvents, jump: InfoJump?, phone: Boolean, onOpenLog: () -> Unit) = BoxWithConstraints(Modifier.fillMaxSize()) {
    val two = maxWidth >= InfoDimens.TwoFrom
    val scroll = rememberScrollState()
    var forwardsAt by remember { mutableFloatStateOf(-1f) }
    var jumped by rememberSaveable { mutableStateOf(jump != InfoJump.Forwards) }
    // Once the parts above have their answers, so nothing that comes later pushes the Forwards away again.
    val settled = listOf(state.stats, state.tunnel, state.tasks, state.collab, state.forwards).none { it is Load.Loading }
    LaunchedEffect(forwardsAt, settled) {
        if (jumped || forwardsAt < 0f) return@LaunchedEffect
        // The parts that have just come in are laid out first.
        if (settled) withFrameNanos { }
        scroll.scrollTo(forwardsAt.roundToInt())
        jumped = settled
    }
    // Where the Forwards begin in the page (its column starts where the page does).
    val mark = Modifier.onGloballyPositioned { c -> val y = c.positionInParent().y; if (y != forwardsAt) forwardsAt = y }
    val gap = Arrangement.spacedBy(DsPageDimens.SectionGap)
    Box(Modifier.fillMaxSize().verticalScroll(scroll).padding(if (phone) DsPageDimens.PadPhone else DsPageDimens.Pad), contentAlignment = Alignment.TopCenter) {
        val col = Modifier.widthIn(max = if (two) InfoDimens.TwoMax else DsPageDimens.ColumnMax).fillMaxWidth()
        if (two) Row(col, horizontalArrangement = gap) {
            Column(Modifier.weight(1f), verticalArrangement = gap) {
                MachineGroup(state.stats, state.net, events.onRetryStats)
                LogGroup(state.logs, onOpenLog)
            }
            Column(Modifier.weight(1f), verticalArrangement = gap) {
                ServerGroup(state, events)
                ReclaimGroup(state.tasks, state.busy, events.onRunTask, events.onRetryTasks)
                CollaboratorsGroup(state, events)
                ForwardsGroup(state, events, mark)
            }
        } else Column(col, verticalArrangement = gap) {
            MachineGroup(state.stats, state.net, events.onRetryStats)
            ServerGroup(state, events)
            ReclaimGroup(state.tasks, state.busy, events.onRunTask, events.onRetryTasks)
            CollaboratorsGroup(state, events)
            ForwardsGroup(state, events, mark)
            LogGroup(state.logs, onOpenLog)
        }
    }
}

/** A section: its head (a name, a count, a tool at the end) over its body. */
@Composable
internal fun InfoSection(
    title: String, modifier: Modifier = Modifier, count: String? = null, end: (@Composable RowScope.() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit,
) {
    Column(modifier.fillMaxWidth()) {
        DsSectionHead(title, count = count, end = end)
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2), content = content)
    }
}

/** A section that could not load: the alert line edge to edge with the section's cards (DsFailed pads for a whole page). */
@Composable
internal fun InfoFailed(text: String, onRetry: (() -> Unit)?) =
    DsAlertLine(DsAlertTone.Bad, text, actionLabel = if (onRetry != null) "Retry" else null, onAction = onRetry)

/** [InfoFailed] for a first load, naming [things]; a route the server does not have is nothing here, and says so (ruling 33). */
@Composable
internal fun InfoNotLoaded(things: String, why: String, onRetry: (() -> Unit)?) =
    if (why == ErrorWords.NOT_SUPPORTED) InfoEmpty("This server does not support ${things.removePrefix("the ")}", "server", "Update the server to use it.")
    else InfoFailed(notLoaded(things, why), onRetry)

/** Nothing here, in a box of its own inside a section. */
@Composable
internal fun InfoEmpty(title: String, icon: String, body: String? = null, action: String? = null, onAction: (() -> Unit)? = null) {
    Box(Modifier.fillMaxWidth().border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard)) {
        DsEmpty(title, icon = icon, body = body, action = action, onAction = onAction, fill = false)
    }
}

/** A quiet line in a section's place while it waits or has nothing to show. */
@Composable
private fun InfoWait(text: String) {
    Text(text, style = DsType.Desc.copy(color = DsColors.T3, textAlign = androidx.compose.ui.text.style.TextAlign.Center), modifier = Modifier.fillMaxWidth().padding(DsDimens.S6))
}

// ─── Now ───

/**
 * Now (the machine): tiles two across, the first as wide as both when they are odd. CPU with its cores as thin
 * grey bars, memory, disk, swap (when there is one), load and traffic (where the system has them: not a 0 that
 * looks measured), each with its line or meter, grey until past 60 and 85 %.
 */
@Composable
fun MachineGroup(stats: Load<Stats>, net: List<NetSample> = emptyList(), onRetry: (() -> Unit)? = null) {
    InfoSection("Now") {
        when (stats) {
            Load.Loading -> InfoWait("Reading the machine")
            is Load.Failed -> InfoNotLoaded("the machine’s numbers", stats.message, onRetry)
            is Load.Ready -> {
                val s = stats.value.system
                if (s == null) InfoWait("The machine's numbers are for the owner.") else NowTiles(s, net)
            }
        }
    }
}

@Composable
private fun NowTiles(s: SystemStats, net: List<NetSample>) {
    val cores = s.cpu.cores
    val tiles = ArrayList<@Composable (Modifier) -> Unit>()
    tiles += { m ->
        Tile("CPU", s.cpu.overall?.let { "${it.roundToInt()}%" } ?: "…", if (cores.isNotEmpty()) "of " + InfoFmt.count(cores.size, "core") else null, m) {
            CoreBars(cores)
            TileLine(listOf(s.history.cpu to (InfoFmt.tone(s.cpu.overall) ?: DsColors.T2)), 100.0)
        }
    }
    val memPct = if (s.mem.total > 0) s.mem.used * 100.0 / s.mem.total else 0.0
    tiles += { m -> Tile("Memory", Fmt.bytes(s.mem.used), "of " + Fmt.bytes(s.mem.total), m) { TileLine(listOf(s.history.mem to (InfoFmt.tone(memPct) ?: DsColors.T2)), 100.0) } }
    tiles += { m -> Tile("Disk", Fmt.bytes(s.disk.used), "of " + Fmt.bytes(s.disk.total), m) { TileMeter(if (s.disk.total > 0) s.disk.used * 100.0 / s.disk.total else 0.0) } }
    if (s.mem.swapTotal > 0) tiles += { m -> Tile("Swap", Fmt.bytes(s.mem.swapUsed), "of " + Fmt.bytes(s.mem.swapTotal), m) { TileMeter(s.mem.swapUsed * 100.0 / s.mem.swapTotal) } }
    // Windows has no load average and no traffic counters: no tile, not a 0 that looks measured.
    s.load?.let { l ->
        tiles += { m ->
            Tile("Load", String.format(Locale.US, "%.2f", l.one), String.format(Locale.US, "%.2f and %.2f", l.five, l.fifteen), m, said = "Load over 1, 5 and 15 minutes") {
                TileMeter(l.one / (cores.size.takeIf { it > 0 } ?: s.host.cores.takeIf { it > 0 } ?: 1) * 100)
            }
        }
    }
    s.net.rxPerSec?.let { rx ->
        tiles += { m ->
            Tile("Traffic", Fmt.rate(rx), "in, ${Fmt.rate(s.net.txPerSec ?: 0.0)} out", m) {
                val top = maxOf(1024.0, net.maxOfOrNull { maxOf(it.rx, it.tx) } ?: 0.0)
                TileLine(listOf(net.map { it.rx } to DsColors.Series1, net.map { it.tx } to DsColors.Series2), top)
            }
        }
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        val odd = tiles.size % 2 == 1
        if (odd) tiles.first()(Modifier.fillMaxWidth())
        for (pair in tiles.drop(if (odd) 1 else 0).chunked(2)) {
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                for (t in pair) t(Modifier.weight(1f).fillMaxHeight())
                if (pair.size == 1) Spacer(Modifier.weight(1f))
            }
        }
    }
}

/** A tile (the web's ds-stat--lg): its name, the figure and what it is out of, then its line or meter at the foot. */
@Composable
private fun Tile(key: String, value: String, of: String?, modifier: Modifier, said: String? = null, foot: @Composable ColumnScope.() -> Unit) {
    val phone = dsPhone()
    val fig = DsType.Label.merge(DsType.Figures).copy(
        fontFamily = DsType.Mono, fontWeight = FontWeight.Medium,
        fontSize = if (phone) InfoDimens.TileValuePhone else DsPlanningDimens.StatValueLg, lineHeight = DsPlanningDimens.StatValueLgLine,
    )
    val ofStyle = DsType.Meta.copy(fontSize = DsPlanningDimens.StatOf)
    Column(
        modifier.border(DsDimens.Hairline, DsColors.Line, DsPlanningDimens.StatShape).padding(DsDimens.Hairline).padding(InfoDimens.TilePad)
            .then(if (said != null) Modifier.semantics { contentDescription = said } else Modifier),
    ) {
        Text(key, style = DsType.Meta.copy(fontSize = DsPlanningDimens.StatKey), maxLines = 1)
        // The phone's figure is smaller, and what it is out of goes under it rather than being cut.
        if (phone) {
            Text(value, style = fig, maxLines = 1)
            if (!of.isNullOrEmpty()) Text(of, style = ofStyle, maxLines = 2)
        } else Text(
            buildAnnotatedString { append(value); if (!of.isNullOrEmpty()) withStyle(ofStyle.toSpanStyle()) { append(" $of") } },
            style = fig, maxLines = 2,
        )
        Spacer(Modifier.height(DsDimens.S2))
        Spacer(Modifier.weight(1f))
        foot()
    }
}

/** A core each, a thin bar filled to its share: grey always, the CPU's line says when it is busy. */
@Composable
private fun CoreBars(cores: List<Double?>) {
    if (cores.isEmpty()) return
    Row(Modifier.fillMaxWidth().height(InfoDimens.Cores).padding(bottom = 0.dp), horizontalArrangement = Arrangement.spacedBy(InfoDimens.CoreGap), verticalAlignment = Alignment.Bottom) {
        cores.forEachIndexed { i, c ->
            val p = (c ?: 0.0).roundToInt().coerceIn(0, 100)
            Box(
                Modifier.weight(1f, fill = false).widthIn(max = InfoDimens.CoreMax).fillMaxWidth().fillMaxHeight().clip(InfoDimens.CoreShape).background(DsColors.MeterTrack)
                    .semantics { contentDescription = "Core ${i + 1}, $p%" },
                contentAlignment = Alignment.BottomCenter,
            ) { Box(Modifier.fillMaxWidth().fillMaxHeight(p / 100f).background(DsColors.T2)) }
        }
    }
    Spacer(Modifier.height(DsDimens.S2))
}

/** One or two lines over the last samples (two needed), scaled to [max]: 1.5 wide, no fill. */
@Composable
private fun TileLine(lines: List<Pair<List<Double?>, Color>>, max: Double) {
    Canvas(Modifier.fillMaxWidth().height(InfoDimens.TileLine).clearAndSetSemantics { }) {
        val stroke = Stroke(InfoDimens.LineW.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round)
        for ((vals, colour) in lines) {
            if (vals.size < 2 || max <= 0) continue
            val path = Path()
            vals.forEachIndexed { j, v ->
                val x = j.toFloat() / (vals.size - 1) * size.width
                val y = size.height * (InfoDimens.LINE_BASE - ((v ?: 0.0) / max).toFloat().coerceIn(0f, 1f) * InfoDimens.LINE_SPAN)
                if (j == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            drawPath(path, colour, style = stroke)
        }
    }
}

/** A meter for a share in %: grey, --warn past 60, --bad past 85. */
@Composable
private fun TileMeter(pct: Double) = DsMeterLine(value = (pct / 100).toFloat().coerceIn(0f, 1f), tone = InfoFmt.tone(pct))

// ─── This server ───

@Composable
private fun ServerGroup(state: InfoState, events: InfoEvents) {
    val rows = serverRows(state.project, state.tunnel.valueOrNull, state.stats.valueOrNull?.system)
    InfoSection("This server") {
        val failed = state.tunnel as? Load.Failed ?: (state.stats as? Load.Failed)?.takeIf { rows.isEmpty() }
        if (rows.isEmpty() && failed == null) InfoWait("Reading the server")
        if (rows.isNotEmpty()) DsListCard(null) {
            for (r in rows) DsKeyValue(
                r.key, r.value, mono = !r.words, copy = r.copy != null, copyText = r.copy ?: r.value,
                modifier = if (r.href != null) Modifier.clickable(onClickLabel = "Open ${r.href}") { events.onOpenUrl(r.href) } else Modifier,
            )
        }
        if (failed != null) InfoNotLoaded(if (failed === state.tunnel) "the server’s address" else "the server’s facts", failed.message, events.onRetryServer)
    }
}

// ─── Reclaim space ───

/**
 * Reclaim space, as the web's: each task with what it frees and Clear (Remove where it destroys), asked first; what
 * it removes by name; a task the machine has but cannot run greyed, with why (an older server leaves those out).
 */
@Composable
fun ReclaimGroup(tasks: Load<List<MaintenanceTask>>, busy: String?, onRun: (MaintenanceTask) -> Unit, onRetry: (() -> Unit)? = null) {
    var ask by remember { mutableStateOf<MaintenanceTask?>(null) }
    val total = tasks.valueOrNull?.let { InfoFmt.reclaimTotal(it) } ?: 0
    InfoSection("Reclaim space", end = if (total > 0) { { Text(dsFigures("", Fmt.bytes(total), " can go"), style = DsType.Meta) } } else null) {
        when (tasks) {
            Load.Loading -> DsLoading(fill = false)
            is Load.Failed -> InfoNotLoaded("what can be reclaimed", tasks.message, onRetry)
            is Load.Ready -> if (tasks.value.isEmpty()) InfoEmpty("Nothing to reclaim here", "trash")
            else DsListCard(null) { for (t in tasks.value) ReclaimRow(t, busy == t.id) { ask = t } }
        }
    }
    ask?.let { t -> DsAsk(InfoAsks.reclaim(t), onOk = { ask = null; onRun(t) }, onCancel = { ask = null }, icon = "trash") }
}

/** A task as a setting row: its name (and "root"), what it does, what it removes or why not; the size and its button. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ReclaimRow(t: MaintenanceTask, busy: Boolean, onAsk: () -> Unit) {
    val phone = dsPhone()
    val has = InfoFmt.canReclaim(t)
    Row(
        Modifier.fillMaxWidth()
            .drawBehind { val h = DsDimens.Hairline.toPx(); drawLine(DsColors.Line, Offset(0f, h / 2), Offset(size.width, h / 2), h) }
            .heightIn(min = if (phone) DsPageDimens.SetMinPhone else DsPageDimens.SetMin)
            .padding(top = DsDimens.Hairline).padding(horizontal = DsPageDimens.SetPadH, vertical = DsPageDimens.SetPadV),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsPageDimens.SetGap),
    ) {
        Column(Modifier.weight(1f).alpha(if (has) 1f else DsDimens.DisabledAlpha), verticalArrangement = Arrangement.spacedBy(DsPageDimens.SetLineGap)) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
                Text(t.label, style = DsType.Label.copy(fontSize = if (phone) DsPageDimens.SetTextPhone else DsPageDimens.SetText), modifier = Modifier.align(Alignment.CenterVertically))
                if (t.elevated) DsTag("root", Modifier.align(Alignment.CenterVertically))
            }
            if (t.description.isNotEmpty()) Text(t.description, style = DsType.Desc)
            InfoFmt.reclaimNote(t)?.let { Text(it, style = DsType.Meta) }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            if (t.available) Text(Fmt.bytes(t.bytes), style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2), maxLines = 1, softWrap = false)
            DsButton(
                if (t.danger) "Remove" else "Clear", onAsk, small = true, enabled = has, busy = busy,
                variant = if (t.danger) DsButtonVariant.Danger else DsButtonVariant.Default,
            )
        }
    }
}

// ─── Collaborators ───

@Composable
private fun CollaboratorsGroup(state: InfoState, events: InfoEvents) {
    var setUp by remember { mutableStateOf(false) }
    val d = state.collab.valueOrNull
    InfoSection("Collaborators", end = {
        DsButton("Invite someone", events.onOpenInvite, variant = DsButtonVariant.Ghost, small = true, enabled = d?.sandbox?.ok == true)
    }) {
        when (val l = state.collab) {
            Load.Loading -> DsLoading(fill = false)
            is Load.Failed -> InfoNotLoaded("the collaborators", l.message, events.onRetryCollab)
            is Load.Ready -> {
                val sb = l.value.sandbox
                // Without it a collaborator's shell reaches the whole machine, so nothing is handed out.
                if (!sb.ok) DsAlertLine(
                    DsAlertTone.Warn, sandboxWords(sb), actionLabel = if (sb.canAutoFix) "Set up" else null, onAction = { setUp = true },
                    actionBusy = state.busy == "sandbox", actionIcon = "shield",
                )
                val people = CollabFmt.people(l.value.collaborators)
                if (people.isEmpty()) {
                    if (sb.ok) InfoEmpty("Nobody else has access", "user-plus", "Someone you invite sees only the projects you choose, in a working copy of their own.")
                } else for (rows in people) PersonCard(rows, state, events)
            }
        }
    }
    if (setUp) DsAsk(InfoAsks.sandbox, onOk = { setUp = false; events.onSandboxSetup() }, onCancel = { setUp = false }, icon = "shield")
}

/** The sandbox notice: what is missing and how to get it. */
fun sandboxWords(sb: SandboxStatus): String {
    val problems = sb.problems.ifEmpty { listOf("The sandbox could not be checked") }
    val how = when {
        sb.canAutoFix -> ""
        !sb.supported -> " Collaborators need Crundi on Linux."
        else -> " On the server run: sudo apt-get install -y bubblewrap socat"
    }
    return "The sandbox is not set up, so nobody can be invited and collaborators’ chats do not start. " + problems.joinToString(". ") + "." + how
}

/** One person: their name and tokens, a meter when they have a limit, a row per project, the sites they may reach. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PersonCard(rows: List<CollabInvite>, state: InfoState, events: InfoEvents) {
    val first = rows.first()
    val used = rows.sumOf { it.tokensUsed }
    val lim = rows.maxOf { it.tokenLimit }
    val full = lim in 1..used
    val sites = rows.flatMap { it.allowedDomains }.distinct().sorted()
    var menu by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<DsAskSpec?>(null) }
    var askRun by remember { mutableStateOf<() -> Unit>({}) }
    var limiting by remember { mutableStateOf(false) }
    DsListCard(null) {
        Row(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S3, vertical = DsDimens.S2), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Column(Modifier.weight(1f)) {
                Text(first.name, style = DsType.Label)
                Text(CollabFmt.personLine(rows), style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Sans, color = if (full) DsColors.Bad else DsColors.T2))
            }
            Box {
                DsIconButton("more", "What to do with ${first.name}", { menu = true }, row = true, open = menu)
                DsActionMenu(menu, { menu = false }, title = first.name, alignEnd = true, items = listOfNotNull(
                    DsActItem("New passcode", icon = "key") { ask = InfoAsks.reissue(first); askRun = { events.onReissue(first) } },
                    DsActItem(if (lim > 0) "Change the limit" else "Set a limit", icon = "bar-chart", value = if (lim > 0) CollabFmt.tokens(lim) else null) { limiting = true },
                    if (used > 0) DsActItem("Reset the count", icon = "rotate-ccw") { ask = InfoAsks.resetCount(first); askRun = { events.onResetUsage(first) } } else null,
                ))
            }
        }
        if (lim > 0) DsMeterLine(
            Modifier.padding(start = DsDimens.S3, end = DsDimens.S3, bottom = DsDimens.S3), value = (used.toFloat() / lim).coerceIn(0f, 1f),
            tone = if (full) DsColors.Bad else null, label = "${CollabFmt.tokens(used)} of ${CollabFmt.tokens(lim)} tokens",
        )
        for (r in rows) InviteRow(r, state, events)
        if (sites.isNotEmpty()) FlowRow(
            Modifier.fillMaxWidth().drawBehind { val h = DsDimens.Hairline.toPx(); drawLine(DsColors.Line, Offset(0f, h / 2), Offset(size.width, h / 2), h) }
                .padding(horizontal = DsDimens.S3, vertical = DsDimens.S2),
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S1),
        ) {
            Text("Allowed sites", style = DsType.Meta, modifier = Modifier.align(Alignment.CenterVertically))
            for (x in sites) Row(
                Modifier.border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl).padding(start = DsDimens.S2),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S05),
            ) {
                Text(x, style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2), maxLines = 1)
                // From their next chat on: the one running keeps what it was given.
                DsIconButton("x", "Remove $x from their allowed sites", { events.onRemoveSite(first, x) }, row = true, enabled = state.busy != first.id)
            }
        }
    }
    ask?.let { spec -> DsAsk(spec, onOk = { ask = null; askRun() }, onCancel = { ask = null }, icon = if (spec.confirm == "New passcode") "key" else "rotate-ccw") }
    if (limiting) {
        val send = rememberFormSend()
        FormDialog("Token limit for ${first.name}", { limiting = false }, send.busy) { leave ->
            LimitForm(lim, leave, send, onDone = { limiting = false }, onSave = { events.onSetLimit(first, it) })
        }
    }
}

/** A project they have: its name and their branch, the time left, and what can be done with it. */
@Composable
private fun InviteRow(r: CollabInvite, state: InfoState, events: InfoEvents) {
    var menu by remember { mutableStateOf(false) }
    var ask by remember { mutableStateOf<DsAskSpec?>(null) }
    var extending by remember { mutableStateOf(false) }
    val name = state.projectName(r.project)
    val off = r.revoked || r.expired
    val busy = state.busy == r.id
    Row(
        Modifier.fillMaxWidth().dsEdge(top = true).heightIn(min = if (dsPhone()) DsPlanningDimens.LcardRowMinPhone else DsPlanningDimens.LcardRowMin)
            .padding(top = DsDimens.Hairline).padding(horizontal = DsPlanningDimens.LcardPadH, vertical = DsPlanningDimens.LcardRowPadV),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.LcardRowGap),
    ) {
        Column(Modifier.weight(1f)) {
            Text(name, style = DsType.Label)
            if (r.branch.isNotEmpty()) Text(r.branch, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T2))
        }
        Text(CollabFmt.left(r, state.now), style = DsType.Meta.copy(color = if (off) DsColors.Bad else DsColors.T2), maxLines = 1, softWrap = false)
        Box {
            DsIconButton("more", "What to do with ${r.name} in $name", { menu = true }, row = true, open = menu)
            val wait = if (busy) "Working on it…" else null
            DsActionMenu(menu, { menu = false }, title = "${r.name} in $name", alignEnd = true, items = dsActs(
                listOf(
                    DsActItem("Extend", icon = "clock", why = wait) { extending = true },
                    DsActItem("Merge", icon = "git-merge", why = wait, description = "Their branch into the project's") { events.onMergePreview(r) },
                    if (r.revoked) DsActItem("Restore", icon = "rotate-ccw", why = wait) { events.onRestore(r) }
                    else DsActItem("Revoke", icon = "slash", why = wait) { ask = InfoAsks.revoke(r, name) },
                ),
                listOf(DsActItem("Remove", icon = "trash", danger = true, why = wait) { ask = InfoAsks.remove(r, name) }),
            ))
        }
    }
    ask?.let { spec ->
        DsAsk(spec, onOk = { ask = null; if (spec.confirm == "Revoke") events.onRevoke(r) else events.onRemove(r) }, onCancel = { ask = null },
            icon = if (spec.confirm == "Revoke") "slash" else "trash")
    }
    if (extending) {
        val send = rememberFormSend()
        FormDialog("Extend ${r.name} in $name", { extending = false }, send.busy) { leave ->
            ExtendForm(state.now, leave, send, onDone = { extending = false }, onExtend = { events.onExtend(r, it) })
        }
    }
}

// ─── The forms ───

/** How long, in days or hours, with the day it ends under it. */
@Composable
private fun LastsField(amount: String, onAmount: (String) -> Unit, hours: Boolean, onHours: (Boolean) -> Unit, error: String?, desc: String?) {
    FormField("Access lasts", desc = desc, error = error) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            FormInput(amount, onAmount, Modifier.width(DsPageDimens.NumberW * 1.5f), error = error, digits = 4)
            DsSelect(if (hours) "hours" else "days", listOf(DsOption("days", "Days"), DsOption("hours", "Hours")), { onHours(it == "hours") }, Modifier.weight(1f), label = "Days or hours", height = dsFieldHeight())
        }
    }
}

/** When access given now for [amount] would end, in words. */
private fun untilWords(now: Long, amount: String, hours: Boolean): String? {
    val h = CollabFmt.hours(amount, hours) ?: return null
    if (h > CollabFmt.YEAR_HOURS) return null
    return "Ends ${CollabFmt.ends(now + h * 3_600_000L)}. You can extend or revoke it at any time."
}

/**
 * The web's invite form: their name, Telegram, how long, a token limit, the projects (a list of its own that scrolls,
 * so forty projects do not push the buttons away). It stays, with every word, until [onCreate] has come back; what that
 * throws is said over the fields. [draft]: what stands in it at first.
 */
@Composable
fun InviteForm(
    projects: List<Project>, current: String?, sandboxOk: Boolean, now: Long, onCancel: () -> Unit, onCreate: suspend (CollabRequest) -> Unit,
    send: FormSend = rememberFormSend(), draft: CollabRequest? = null,
) {
    var name by remember { mutableStateOf(draft?.name.orEmpty()) }
    var telegram by remember { mutableStateOf(draft?.telegram.orEmpty()) }
    var picked by remember { mutableStateOf(draft?.projects?.toSet() ?: setOfNotNull(current)) }
    val byDays = draft == null || draft.hours % 24 == 0
    var amount by remember { mutableStateOf(draft?.let { if (byDays) "${it.hours / 24}" else "${it.hours}" } ?: "7") }
    var hoursUnit by remember { mutableStateOf(!byDays) }
    var limit by remember { mutableStateOf(draft?.tokenLimit?.takeIf { it > 0 }?.let(CollabFmt::tokens).orEmpty()) }
    var tried by remember { mutableStateOf(false) }
    val start = remember { listOf(name, telegram, amount, hoursUnit, limit, picked) }
    DsFormLeave(DsLeave.of(send.busy, start.zip(listOf(name, telegram, amount, hoursUnit, limit, picked))))
    val lastsErr = CollabFmt.lastsError(amount, hoursUnit)
    val tok = if (limit.isBlank()) 0L else CollabFmt.parseTokens(limit)
    val nameErr = if (tried && name.isBlank()) "Give them a name" else null
    val pickErr = if (tried && picked.isEmpty()) "Choose at least one project" else null
    Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        send.error?.let { DsAlertLine(DsAlertTone.Bad, it, icon = "alert-circle") }
        // It holds the button back.
        if (!sandboxOk) DsAlertLine(DsAlertTone.Warn, "Set up the sandbox first.")
        FormField("Their name", desc = "They type this to sign in.", error = nameErr) {
            FormInput(name, { name = it.take(40) }, placeholder = "Sam", error = nameErr)
        }
        FormField("Telegram username (optional)", desc = "With it they can sign in with Telegram instead of a passcode.") {
            FormInput(telegram, { telegram = it.removePrefix("@").take(40) }, placeholder = "without the @")
        }
        LastsField(amount, { amount = it }, hoursUnit, { hoursUnit = it }, if (tried || amount.isNotEmpty()) lastsErr else null, untilWords(now, amount, hoursUnit))
        FormField("Token limit (optional)", desc = "Over all their projects. Their chat stops when it is reached; you can change it later.",
            error = if (tok == null) "Try something like 2M or 500k" else null) {
            FormInput(limit, { limit = it.take(16) }, placeholder = "2M or 500k", error = if (tok == null) "Try something like 2M or 500k" else null)
        }
        FormField("Projects", desc = "Each has a working copy and a branch of its own.", error = pickErr) {
            Column(
                Modifier.fillMaxWidth().heightIn(max = InfoDimens.PickMax).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl)
                    .verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S3, vertical = DsDimens.S1),
            ) {
                val touch = dsPhone()
                for (p in projects) DsCheckbox(
                    p.alias in picked, { on -> picked = if (on) picked + p.alias else picked - p.alias }, Modifier.fillMaxWidth().heightIn(min = DsPlanningDimens.Field32),
                    label = p.label, compact = !touch,
                )
            }
        }
        DsAskButtons("Create access", {
            tried = true
            val h = CollabFmt.hours(amount, hoursUnit)
            if (name.isNotBlank() && picked.isNotEmpty() && lastsErr == null && tok != null && h != null) {
                val r = CollabRequest(name.trim(), telegram.trim(), projects.map { it.alias }.filter { it in picked }, h, tok)
                send.go { onCreate(r) }
            }
        }, onCancel, busy = send.busy, enabled = sandboxOk)
    }
}

/** Extend: how long from now. */
@Composable
fun ExtendForm(now: Long, onCancel: () -> Unit, send: FormSend, onDone: () -> Unit, onExtend: suspend (Int) -> Unit) {
    var amount by remember { mutableStateOf("7") }
    var hoursUnit by remember { mutableStateOf(false) }
    val err = CollabFmt.lastsError(amount, hoursUnit)
    Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        send.error?.let { DsAlertLine(DsAlertTone.Bad, it, icon = "alert-circle") }
        LastsField(amount, { amount = it }, hoursUnit, { hoursUnit = it }, err, listOfNotNull("From now on.", untilWords(now, amount, hoursUnit)?.substringBefore(". You")?.plus(".")).joinToString(" "))
        DsAskButtons("Extend", { CollabFmt.hours(amount, hoursUnit)?.takeIf { err == null }?.let { h -> send.go(onDone) { onExtend(h) } } }, onCancel, busy = send.busy, enabled = err == null)
    }
}

/** The token limit over all their projects; empty for none. */
@Composable
fun LimitForm(current: Long, onCancel: () -> Unit, send: FormSend, onDone: () -> Unit, onSave: suspend (Long) -> Unit) {
    var text by remember { mutableStateOf(if (current > 0) CollabFmt.tokens(current) else "") }
    val tok = if (text.isBlank()) 0L else CollabFmt.parseTokens(text)
    Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        send.error?.let { DsAlertLine(DsAlertTone.Bad, it, icon = "alert-circle") }
        FormField("Tokens", desc = "Over all their projects. Empty: no limit.", error = if (tok == null) "Try something like 2M or 500k" else null) {
            FormInput(text, { text = it.take(16) }, placeholder = "2M or 500k", error = if (tok == null) "Try something like 2M or 500k" else null)
        }
        DsAskButtons("Save", { tok?.let { n -> send.go(onDone) { onSave(n) } } }, onCancel, busy = send.busy, enabled = tok != null)
    }
}

/** The one time a passcode is seen (it is stored hashed): where, who and the code, each with Copy, and all of it at once. */
@Composable
fun PasscodeCard(p: PasscodeShown, signInUrl: String, events: InfoEvents, modifier: Modifier = Modifier) {
    val clip = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }
    LaunchedEffect(copied) { if (copied) { kotlinx.coroutines.delay(DsPageDimens.CopiedMs); copied = false } }
    Column(modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        DsListCard(null) {
            DsKeyValue("Sign in at", signInUrl, copy = true)
            DsKeyValue("Name", p.name, copy = true)
            DsKeyValue("Passcode", p.passcode, copy = true)
            if (p.projects.isNotEmpty()) DsKeyValue("Projects", p.projects.joinToString(", "), mono = false)
            if (p.endsAt > 0) DsKeyValue("Ends", CollabFmt.ends(p.endsAt), mono = false)
        }
        Text("The passcode is shown only now. It cannot be looked up later, only replaced with a new one.", style = DsType.Desc)
        DsAskButtons("Done", events.onClosePasscode, { clip.setText(AnnotatedString(passcodeWords(p, signInUrl))); copied = true }, cancel = if (copied) "Copied" else "Copy everything")
    }
}

/** What "Copy everything" takes: the three things to send, and how to use them. */
fun passcodeWords(p: PasscodeShown, signInUrl: String): String = listOfNotNull(
    "Crundi access for ${p.name}", "", "Sign in: $signInUrl", "Name: ${p.name}", "Passcode: ${p.passcode}",
    p.projects.takeIf { it.isNotEmpty() }?.let { "Projects: " + it.joinToString(", ") },
    if (p.endsAt > 0) "Access ends: " + CollabFmt.ends(p.endsAt) else null,
    "", "Open the link, choose \"I was invited to a project\", and use the name and passcode above.",
).joinToString("\n")

// ─── The log ───

/** The server's log: live, with times, warnings and errors in their colours; Copy in its corner, Open for its own page. */
@Composable
private fun LogGroup(logs: Load<List<ServerLog>>, onOpen: () -> Unit) {
    InfoSection("Log", end = { DsButton("Open", onOpen, variant = DsButtonVariant.Ghost, small = true) }) {
        LogBox(logs, DsPageDimens.OutMaxH)
    }
}

@Composable
private fun LogBox(logs: Load<List<ServerLog>>, maxHeight: androidx.compose.ui.unit.Dp?, modifier: Modifier = Modifier) {
    val lines = remember(logs) {
        when (logs) {
            Load.Loading -> emptyList()
            is Load.Failed -> listOf(DsOutLine("The log could not be read: ${logs.message}", bad = true))
            is Load.Ready -> InfoFmt.logLines(logs.value)
        }
    }
    DsOutputBox(lines, modifier, maxHeight = maxHeight, empty = if (logs is Load.Loading) "Reading the log" else "No log lines yet.")
}

/** The log on a page of its own: Back to Info. */
@Composable
private fun LogPage(logs: Load<List<ServerLog>>, onBack: () -> Unit) {
    Column(Modifier.fillMaxSize()) {
        DsPageBar("Server log", onBack = onBack)
        LogBox(logs, null, Modifier.weight(1f).padding(DsDimens.S3))
    }
}
