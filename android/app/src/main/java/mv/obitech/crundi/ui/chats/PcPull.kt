package mv.obitech.crundi.ui.chats

import androidx.compose.ui.platform.LocalConfiguration
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsFoot
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.theme.DsChatLog
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.PcPullRun
import mv.obitech.crundi.api.model.PullCommits
import mv.obitech.crundi.api.model.PullDestination
import mv.obitech.crundi.api.model.PullPreview
import mv.obitech.crundi.api.model.PullResult
import mv.obitech.crundi.api.model.PullRow
import mv.obitech.crundi.api.str
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.icons.CrundiIcon

/**
 * "Bring changes back" from a chat (or a terminal) on a PC, as the web's
 * (app/vendor/crundi-pc-pull.js; specs/workers-protocol.md, "Bringing work
 * back: look, choose, cancel"):
 *
 *  1. a look first: what would come, file by file, with sizes and marks for
 *     large files and cache folders, each with a tick box. Caches start
 *     unticked; what is unticked stays on the PC, and the server remembers it;
 *  2. the transfer, which runs on the server: a bar with how much of how
 *     much, and Cancel (which leaves the server untouched);
 *  3. how it ended: what came, where it went, what was left on the PC.
 *
 * Start answers at once. How it goes comes over the event stream ("pc-pull"),
 * and whenever that says nothing for a while, the request dropped, or the
 * app comes back to the front, the server is ASKED (chat-pull-status): a
 * pull is never called a failure for a connection that went away. A pull
 * the server no longer knows (it restarted) is ended in words.
 *
 * Offered when the server lists "pc-pull" ([mv.obitech.crundi.api.WorkersApi.pullSupported]);
 * an older server keeps the one-request way (WorkersApi.pullChat).
 */
object PcPulls {
    const val NOT_RECEIVED = "The server did not get the request. Nothing was brought back."
    const val FAILED = "Could not bring the changes back."

    /** The spec's words for a pull that did not outlive the server. */
    fun lost(pc: String, applying: Boolean): String {
        val name = pc.ifEmpty { "the PC" }
        return if (applying) "The server restarted while the work was being put in place. It is still on $name: bring it back again to be sure all of it is here."
        else "The server restarted before this finished. Nothing was put in place; the work is still on $name."
    }

    fun title(pc: String): String = "Bring changes back" + if (pc.isNotEmpty()) " from $pc" else ""

    // ─── Words ───

    /** "512 B", "3.0 MB", "141 MB": as the web's dialog. */
    fun size(n: Long): String {
        if (n < 1024) return "${n.coerceAtLeast(0)} B"
        val units = listOf("KB", "MB", "GB", "TB")
        var v = n / 1024.0
        var i = 0
        while (v >= 1024 && i < units.size - 1) { v /= 1024; i++ }
        return (if (v >= 100) Math.round(v).toString() else String.format(java.util.Locale.US, "%.1f", v)) + " " + units[i]
    }
    fun files(n: Int): String = String.format(java.util.Locale.US, "%,d", n) + if (n == 1) " file" else " files"
    fun commits(c: PullCommits): String = "${c.count} commit" + if (c.count == 1) "" else "s"

    /** Under the list: where it would land. */
    fun whereText(d: PullDestination?): String = when {
        d == null -> ""
        d.isBranch -> "To branch ${d.branch} on the server."
        else -> "To ${d.rel.ifEmpty { d.path }} beside the project (it has no git)."
    }

    /** The second line of a row: a folder's count, "new", "removed on <PC>". */
    fun rowNote(r: PullRow, pc: String): String = listOfNotNull(
        if (r.dir) files(r.files) else null,
        if (r.status == "added" && !r.dir) "new" else null,
        if (r.removed) "removed on " + pc.ifEmpty { "the PC" } else null,
    ).joinToString(" · ")

    // ─── The preview: ticks and totals ───

    /** Is this row ticked now: as the person set it here, else as the server remembers. */
    fun ticked(p: PullScreen.Preview, r: PullRow): Boolean = p.ticks[r.path] ?: r.ticked

    fun tick(ui: PcPullUi, path: String, on: Boolean): PcPullUi {
        val p = ui.screen as? PullScreen.Preview ?: return ui
        return ui.copy(screen = p.copy(ticks = p.ticks + (path to on)))
    }

    /** What comes and what stays, with the ticks as they are. */
    data class Totals(val bringFiles: Int, val bringBytes: Long, val stayFiles: Int, val stayBytes: Long, val commits: PullCommits?) {
        /** "1 commit, 4 files, 103 MB". */
        val bring: String get() = listOfNotNull(commits?.let { commits(it) }, if (bringFiles > 0) files(bringFiles) else null, size(bringBytes + (commits?.bytes ?: 0))).joinToString(", ")
        /** "7 files, 140 B"; only removals left: "1 file". */
        val stay: String get() = if (stayFiles == 0) "" else files(stayFiles) + if (stayBytes > 0) ", " + size(stayBytes) else ""
        /** Something would come. */
        val any: Boolean get() = bringFiles > 0 || commits != null
    }

    fun totals(p: PullScreen.Preview): Totals {
        var bf = 0; var bb = 0L; var sf = 0; var sb = 0L
        for (r in p.preview.rows) {
            if (ticked(p, r)) { bf += r.count; bb += r.weight } else { sf += r.count; sb += r.weight }
        }
        // What did not fit the list comes with the pull: it cannot be unticked.
        p.preview.more?.let { bf += it.files; bb += it.bytes }
        return Totals(bf, bb, sf, sb, p.preview.commits?.takeIf { it.count > 0 })
    }

    /**
     * What Start sends: [leave] is every row that is not a cache and is
     * unticked, [take] every cache that is ticked. A folder row is its path
     * with the trailing "/", which stands for everything under it.
     */
    fun choice(p: PullScreen.Preview): Pair<List<String>, List<String>> {
        val leave = p.preview.rows.filter { !it.cache && !ticked(p, it) }.map { it.path }
        val take = p.preview.rows.filter { it.cache && ticked(p, it) }.map { it.path }
        return leave to take
    }

    // ─── The states ───

    /**
     * The sheet opened and the server said how things stand: a pull that is
     * going is shown as it goes (somebody started it, here or elsewhere);
     * anything else means "ask for the preview". The run the server already
     * had is remembered ([PcPullUi.before]), so that it is never taken for
     * the one about to be started.
     */
    fun opened(ui: PcPullUi, status: PcPullRun?): PcPullUi {
        if (status == null) return ui
        val named = ui.copy(pc = status.pc.ifEmpty { ui.pc }, before = status.id)
        return if (status.going) heard(named.copy(before = ""), status) else named
    }

    fun previewed(ui: PcPullUi, pv: PullPreview): PcPullUi {
        val screen = when {
            // An older worker: it cannot say what would come, nor leave anything.
            !pv.supported -> PullScreen.OldWorker(pv.reason.ifEmpty { "The PC app on ${pv.pc.ifEmpty { ui.pc.ifEmpty { "the PC" } }} needs an update to show what would come back and let you choose. You can still bring everything back." }, pv.destination)
            pv.nothing || (pv.rows.isEmpty() && (pv.commits?.count ?: 0) == 0 && (pv.more?.files ?: 0) == 0) -> PullScreen.Nothing
            else -> PullScreen.Preview(pv)
        }
        return ui.copy(pc = pv.pc.ifEmpty { ui.pc }, screen = screen, waiting = false)
    }

    /**
     * The preview's answer arrived. Taken only while the sheet is still
     * asking: if a pull started meanwhile (somebody pressed it elsewhere, and
     * the event put the bar up), the late list does not replace the bar.
     */
    fun previewArrived(ui: PcPullUi, pv: PullPreview): PcPullUi = if (ui.screen is PullScreen.Asking) previewed(ui, pv) else ui
    /** The preview could not be had: said only while still asking, for the same reason. */
    fun previewFailed(ui: PcPullUi, message: String): PcPullUi = if (ui.screen is PullScreen.Asking) failed(ui, message) else ui

    /**
     * May the status be asked now (the stream went quiet, the app came back)?
     * Whenever a bar shows, except while the Start request is still on its
     * way: the answer could then say "no pull" a moment before the request
     * arrives. Once Start has ended without an answer ([startUnanswered]) it
     * is asked like any other, and asked again until the server answers.
     */
    fun mayAskStatus(ui: PcPullUi): Boolean = (ui.screen as? PullScreen.Going)?.let { !it.starting || it.unanswered } == true

    /**
     * The Start request ended and brought no answer (no network, a timeout, a
     * 5xx). Whether the server got it is not known: the bar stays on
     * "Starting", and from now on the status is asked ([mayAskStatus]) until
     * the server says the pull is running, has ended, or never arrived.
     */
    fun startUnanswered(ui: PcPullUi): PcPullUi =
        (ui.screen as? PullScreen.Going)?.takeIf { it.starting }?.let { ui.copy(screen = it.copy(unanswered = true)) } ?: ui

    /** Bring back was pressed: the bar shows at once, before the server has answered. */
    fun starting(ui: PcPullUi): PcPullUi = ui.copy(screen = PullScreen.Going(PcPullRun(state = "running"), starting = true), last = null, waiting = false)

    /** Cancel was pressed. */
    fun cancelling(ui: PcPullUi): PcPullUi = (ui.screen as? PullScreen.Going)?.let { ui.copy(screen = it.copy(cancelling = true)) } ?: ui

    /**
     * A word about a pull that is, or was, running: the answer to Start or
     * Cancel, an event, a status. An answer that was on its way while the
     * pull ended does not bring the bar back, and an older pull's late word
     * does not replace the one on screen.
     */
    fun heard(ui: PcPullUi, pull: PcPullRun): PcPullUi {
        if (pull.idle) return ui
        val shown = ui.last
        if (shown != null && shown.id.isNotEmpty()) {
            if (shown.id == pull.id && !shown.going && pull.going) return ui
            if (shown.id != pull.id && shown.going && !pull.going) return ui
        }
        val r = pull.result
        val screen: PullScreen = when (pull.state) {
            "running", "applying" -> PullScreen.Going(pull, cancelling = (ui.screen as? PullScreen.Going)?.cancelling == true && pull.canCancel)
            "done" -> PullScreen.Done(r ?: PullResult(ok = true, text = "The changes are back."))
            "cancelled" -> PullScreen.Cancelled(r?.text?.removePrefix("Cancelled.")?.trim().orEmpty().ifEmpty { "Nothing was changed on the server." })
            else -> PullScreen.Failed(r?.error.orEmpty().ifEmpty { r?.text.orEmpty() }.ifEmpty { FAILED })
        }
        // A run that ended on this sheet is "the run the server already had"
        // for the next attempt: after Try again and Bring back, a Start that
        // never arrives must not show this one's ending as its own.
        val before = if (!pull.going && pull.id.isNotEmpty()) pull.id else ui.before
        return ui.copy(pc = pull.pc.ifEmpty { ui.pc }, screen = screen, last = pull, waiting = false, before = before)
    }

    /** An event from the stream: taken while a pull shows, or while still asking and one turns out to be going. */
    fun event(ui: PcPullUi, pull: PcPullRun): PcPullUi =
        if (ui.screen is PullScreen.Going || (ui.screen is PullScreen.Asking && pull.going)) heard(ui, pull) else ui

    /**
     * chat-pull-status answered while the sheet shows a pull as going.
     * A pull does not outlive the server: when the server knows of none
     * ("idle"), or only of another one that has ended, the bar is ended in
     * words, with Try again. A Start whose request never arrived says so
     * (the run the server had before is not taken for the new one).
     */
    fun status(ui: PcPullUi, pull: PcPullRun): PcPullUi {
        val g = ui.screen as? PullScreen.Going ?: return if (pull.going) event(ui, pull) else ui
        if (g.starting) {
            return if (pull.idle || (!pull.going && pull.id == ui.before)) ui.copy(screen = PullScreen.Failed(NOT_RECEIVED), last = null, waiting = false)
            else heard(ui, pull)
        }
        val mine = g.pull.id
        if (pull.idle || (mine.isNotEmpty() && pull.id != mine && !pull.going)) {
            return ui.copy(screen = PullScreen.Failed(lost(ui.pc, g.pull.applying)), last = null, waiting = false)
        }
        // Another pull is running now (ours is gone with the server that had it): that one is what is happening.
        if (mine.isNotEmpty() && pull.id != mine) return heard(ui.copy(last = null), pull)
        return heard(ui, pull)
    }

    /** chat-pull-status was refused: the chat is no longer on a PC here. Nothing to try again. */
    fun gone(ui: PcPullUi, message: String): PcPullUi = ui.copy(screen = PullScreen.Failed(message.ifEmpty { "This chat is no longer running on a PC." }, again = false), last = null, waiting = false)

    /** No answer at all (the connection is away): the bar stays, and says it is waiting. */
    fun unanswered(ui: PcPullUi): PcPullUi = if (ui.screen is PullScreen.Going) ui.copy(waiting = true) else ui

    /** A failure of the preview or of Start itself, in words. */
    fun failed(ui: PcPullUi, message: String): PcPullUi = ui.copy(screen = PullScreen.Failed(message.ifEmpty { FAILED }), last = null, waiting = false)

    // ─── The bar ───

    /** "3.4 MB of 12.0 MB", "512 KB received", "It has all arrived. Putting it in place…". */
    fun progressLine(g: PullScreen.Going): String = when {
        g.pull.applying -> "It has all arrived. Putting it in place…"
        g.starting -> "Starting…"
        g.pull.totalBytes > 0 -> size(g.pull.receivedBytes) + " of " + size(g.pull.totalBytes)
        else -> size(g.pull.receivedBytes) + " received"
    }
    /** 0..1, or null when the PC does not say how much is coming. */
    fun fraction(g: PullScreen.Going): Float? = when {
        g.pull.applying -> 1f
        g.pull.totalBytes > 0 -> (g.pull.receivedBytes.toFloat() / g.pull.totalBytes).coerceIn(0f, 1f)
        else -> null
    }
    fun progressNote(g: PullScreen.Going, pc: String, waiting: Boolean): String = listOfNotNull(
        if (g.pull.files >= 0) files(g.pull.files) else null,
        if (!g.starting && !g.pull.applying && g.pull.totalBytes <= 0) "The PC app on ${pc.ifEmpty { "the PC" }} does not say how much is coming." else null,
        when {
            // Start got no answer: whether it runs there is exactly what is not known yet.
            g.starting && g.unanswered -> "No answer from the server yet. Asking it whether this started."
            waiting -> "Waiting for the server: it carries on there."
            else -> "It carries on if you close this."
        },
    ).joinToString(" · ")
    /** Cancel is offered while it is arriving, never once it is being put in place. */
    fun canCancel(g: PullScreen.Going): Boolean = !g.pull.applying && g.pull.canCancel && !g.cancelling

    // ─── The stream, and a screen whose sheet is shut ───

    /** A chat's pull from the server's `pc-pull` event ({ chat, pull }); null for another chat's. */
    fun fromEvent(obj: JsonObject, chatId: String): PcPullRun? {
        val pull = runCatching { (obj["pull"] as? JsonObject)?.let { CrundiJson.decodeFromJsonElement<PcPullRun>(it) } }.getOrNull() ?: return null
        val chat = obj.str("chat").orEmpty().ifEmpty { pull.chat }
        return if (chat == chatId) pull else null
    }

    /**
     * For a screen that is not showing the sheet: [seen] is the pull it saw
     * going. Returns the pull to keep following ("" for none) and, when that
     * one has ended, what to say: (words, isError).
     */
    fun follow(seen: String, pull: PcPullRun): Pair<String, Pair<String, Boolean>?> = when {
        pull.going -> pull.id to null
        seen.isNotEmpty() && pull.id == seen -> "" to endWords(pull)
        else -> seen to null
    }
    /** The same, from a status asked on coming back to the front. */
    fun followStatus(seen: String, pull: PcPullRun, pc: String): Pair<String, Pair<String, Boolean>?> = when {
        seen.isEmpty() -> follow(seen, pull)
        pull.idle || (pull.id != seen && !pull.going) -> "" to (lost(pc, false) to true)
        else -> follow(seen, pull)
    }
    private fun endWords(pull: PcPullRun): Pair<String, Boolean>? {
        val r = pull.result
        return when (pull.state) {
            "done" -> listOf(r?.text.orEmpty().ifEmpty { "The changes are back." }, r?.leftText.orEmpty()).filter { it.isNotEmpty() }.joinToString(" ") to false
            "failed" -> (r?.error.orEmpty().ifEmpty { r?.text.orEmpty() }.ifEmpty { FAILED }) to true
            // Cancelled: the person did that, on some screen; nothing to add.
            else -> null
        }
    }
}

/** What the sheet shows. */
sealed interface PullScreen {
    /** Asking the server how things stand, then what would come. */
    data object Asking : PullScreen
    /** The list. [ticks]: what the person changed here, by row path. */
    data class Preview(val preview: PullPreview, val ticks: Map<String, Boolean> = emptyMap()) : PullScreen
    /** The PC's worker cannot preview: everything, or nothing. */
    data class OldWorker(val reason: String, val destination: PullDestination?) : PullScreen
    data object Nothing : PullScreen
    /**
     * Arriving, or being put in place. [starting]: pressed, the server has not
     * answered yet; with [unanswered] the Start request has ended without an
     * answer (it is no longer on its way), so the server is asked whether it started.
     */
    data class Going(val pull: PcPullRun, val starting: Boolean = false, val cancelling: Boolean = false, val unanswered: Boolean = false) : PullScreen
    data class Done(val result: PullResult) : PullScreen
    data class Cancelled(val text: String) : PullScreen
    data class Failed(val text: String, val again: Boolean = true) : PullScreen
}

/**
 * The sheet's state. [last]: the pull last shown (so a late answer never
 * undoes a newer one). [before]: the run the server already had, when the
 * sheet opened or since (one that ended on this sheet). [waiting]: the
 * server is not answering just now.
 */
data class PcPullUi(val pc: String = "", val screen: PullScreen = PullScreen.Asking, val last: PcPullRun? = null, val before: String = "", val waiting: Boolean = false)

class PcPullActions(
    val onTick: (String, Boolean) -> Unit = { _, _ -> },
    val onBring: () -> Unit = {},
    val onBringAll: () -> Unit = {},
    val onCancel: () -> Unit = {},
    val onAgain: () -> Unit = {},
    /** Open where it went (the Files screen there); null where this window cannot (a bubble): the path is shown to copy. */
    val onOpen: ((PullDestination) -> Unit)? = null,
    val onCopy: (String) -> Unit = {},
    val onClose: () -> Unit = {},
)

/** "Bring changes back", over the page: a dialog, a sheet on the phone. */
@Composable
fun PcPullDialog(ui: PcPullUi, a: PcPullActions) = DsDialog(a.onClose, PcPulls.title(ui.pc), closeButton = false) { PcPullBody(ui, a) }

/** What is in it. Stateless (also what pictures draw). */
@Composable
fun PcPullBody(ui: PcPullUi, a: PcPullActions) {
    Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        when (val s = ui.screen) {
            PullScreen.Asking -> {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Spinner(DsDimens.IconRow)
                    Text("Asking ${ui.pc.ifEmpty { "the PC" }} what would come back…", style = DsType.Body)
                }
                DsFoot { size -> DsButton("Close", a.onClose, size) }
            }
            is PullScreen.Preview -> PreviewBody(ui, s, a)
            is PullScreen.OldWorker -> {
                Text(s.reason, style = DsType.Body)
                PcPulls.whereText(s.destination).takeIf { it.isNotEmpty() }?.let { Text(it, style = DsType.Desc) }
                DsFoot { size ->
                    DsButton("Cancel", a.onClose, size)
                    DsButton("Bring everything back", a.onBringAll, size, variant = DsButtonVariant.Primary)
                }
            }
            PullScreen.Nothing -> {
                Text("Nothing to bring back.", style = DsType.Body)
                Text("${ui.pc.ifEmpty { "The PC" }} has no changes for this chat that are not here already.", style = DsType.Desc)
                DsFoot { size -> DsButton("Close", a.onClose, size, variant = DsButtonVariant.Primary) }
            }
            is PullScreen.Going -> {
                // A pull of unknown size: the shared spinner beside its line, no sliding bar; a known size: the meter.
                val fraction = PcPulls.fraction(s)
                if (fraction == null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    Spinner(DsDimens.IconRow)
                    Text(PcPulls.progressLine(s), style = DsType.Body)
                } else {
                    Text(PcPulls.progressLine(s), style = DsType.Body)
                    PullBar(fraction)
                }
                Text(PcPulls.progressNote(s, ui.pc, ui.waiting), style = DsType.Desc)
                DsFoot { size ->
                    DsButton("Hide", a.onClose, size)
                    // Once it has all arrived it is put in place, and that is seen through.
                    if (!s.pull.applying) DsButton(if (s.cancelling) "Cancelling…" else "Cancel", a.onCancel, size, variant = DsButtonVariant.Danger, enabled = PcPulls.canCancel(s))
                }
            }
            is PullScreen.Done -> DoneBody(s.result, a)
            is PullScreen.Cancelled -> {
                Text("Cancelled.", style = DsType.Body)
                Text(s.text, style = DsType.Desc)
                DsFoot { size -> DsButton("Close", a.onClose, size, variant = DsButtonVariant.Primary) }
            }
            is PullScreen.Failed -> {
                Text(s.text, style = DsType.Body.copy(color = DsColors.Bad))
                DsFoot { size ->
                    if (s.again) DsButton("Try again", a.onAgain, size)
                    DsButton("Close", a.onClose, size, variant = DsButtonVariant.Primary)
                }
            }
        }
    }
}

@Composable
private fun PreviewBody(ui: PcPullUi, s: PullScreen.Preview, a: PcPullActions) {
    val pv = s.preview
    val pc = ui.pc.ifEmpty { "the PC" }
    Text(listOf(PcPulls.whereText(pv.destination), "What you untick stays on $pc.").filter { it.isNotEmpty() }.joinToString(" "), style = DsType.Desc)
    // The list scrolls in a share of the window, so the totals and the buttons are on screen, however long it is.
    LazyColumn(
        Modifier.heightIn(max = minOf(PullListMaxH, LocalConfiguration.current.screenHeightDp.dp * PULL_LIST_SHARE)).fillMaxWidth()
            .background(DsColors.Bg1, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl),
    ) {
        pv.commits?.takeIf { it.count > 0 }?.let { c ->
            item(key = "\u0000commits") { FixedRow("git-branch", PcPulls.commits(c), "Commits come whole.", c.bytes?.let { PcPulls.size(it) }.orEmpty()) }
        }
        items(pv.rows, key = { it.path }) { r -> PullRowLine(r, PcPulls.ticked(s, r), pc) { a.onTick(r.path, it) } }
        pv.more?.takeIf { it.files > 0 }?.let { m ->
            item(key = "\u0000more") { FixedRow("file", "and ${PcPulls.files(m.files)} more", "Too many to list; they come too.", PcPulls.size(m.bytes)) }
        }
    }
    val t = PcPulls.totals(s)
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            Text("Bring back", style = DsType.Label)
            Text(t.bring, style = DsType.Label.merge(DsType.Figures).copy(textAlign = TextAlign.End), modifier = Modifier.weight(1f))
        }
        if (t.stayFiles > 0) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            Text("Stays on $pc", style = DsType.Desc)
            Text(t.stay, style = DsType.Desc.merge(DsType.Figures).copy(textAlign = TextAlign.End), modifier = Modifier.weight(1f))
        }
    }
    DsFoot { size ->
        DsButton("Cancel", a.onClose, size)
        DsButton("Bring back", a.onBring, size, variant = DsButtonVariant.Primary, enabled = t.any)
    }
}

/** A path, free to wrap after each "/" (a long one must not run off the row, nor lose its file name). */
private fun breakable(path: String): String = path.replace("/", "/\u200B")

@Composable
private fun PullRowLine(r: PullRow, ticked: Boolean, pc: String, onTick: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clickable(onClickLabel = if (ticked) "Leave on the PC" else "Bring back") { onTick(!ticked) }.padding(start = DsDimens.S3, end = DsDimens.S3),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        DsCheckbox(ticked, onTick)
        CrundiIcon(if (r.cache) "archive" else if (r.dir) "folder" else "file", size = DsDimens.IconRow, tint = DsColors.T3)
        Column(Modifier.weight(1f).padding(vertical = DsDimens.S2)) {
            Text(
                breakable(r.path),
                style = DsChatLog.CodeText.copy(color = if (r.removed) DsColors.T2 else DsColors.T1, textDecoration = if (r.removed) TextDecoration.LineThrough else null),
            )
            // The marks sit under the name, not beside it: on a narrow phone the name keeps the row's width.
            val note = PcPulls.rowNote(r, pc)
            if (r.cache || r.large || note.isNotEmpty()) Row(Modifier.padding(top = DsDimens.S05), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                if (r.cache) DsTag("cache")
                if (r.large) DsTag("large", color = DsColors.Warn)
                if (note.isNotEmpty()) Text(note, style = DsType.Meta)
            }
        }
        Text(if (r.removed) "" else PcPulls.size(r.size), style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2, textAlign = TextAlign.End), maxLines = 1, modifier = Modifier.widthIn(min = SizeMinW))
    }
    Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
}

/** A line that always comes (the commits, what did not fit the list): no tick box. */
@Composable
private fun FixedRow(icon: String, text: String, note: String, size: String) {
    // Its icon under the ticked rows' icons (the box's 16 and the gap after it).
    Row(Modifier.fillMaxWidth().padding(start = DsDimens.S3 + DsDimens.S4 + DsDimens.S2, end = DsDimens.S3), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        CrundiIcon(icon, size = DsDimens.IconRow, tint = DsColors.T3)
        Column(Modifier.weight(1f).padding(vertical = DsDimens.S2)) {
            Text(text, style = DsChatLog.CodeText)
            Text(note, style = DsType.Meta)
        }
        Text(size, style = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2, textAlign = TextAlign.End), maxLines = 1, modifier = Modifier.widthIn(min = SizeMinW))
    }
    Box(Modifier.fillMaxWidth().height(DsDimens.Hairline).background(DsColors.Line))
}

@Composable
private fun PullBar(fraction: Float) {
    // The meters' track (4, --bg3) and fill (--t2); it moves only when the PC says more has come.
    LinearProgressIndicator(progress = { fraction }, color = DsColors.T2, trackColor = DsColors.MeterTrack, modifier = Modifier.fillMaxWidth().height(DsDimens.S1).clip(DsDimens.ShapeKbd), drawStopIndicator = {}, gapSize = 0.dp)
}

@Composable
private fun DoneBody(r: PullResult, a: PcPullActions) {
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        Box(Modifier.size(DsDimens.HSm).background(DsColors.OkDim, CircleShape), contentAlignment = Alignment.Center) { CrundiIcon("check", size = DsDimens.IconBtn, tint = DsColors.Ok) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            Text(r.text.ifEmpty { "The changes are back." }, style = DsType.Body)
            if (r.leftText.isNotEmpty()) Text(r.leftText, style = DsType.Desc)
        }
    }
    val dest = r.destination?.takeIf { it.path.isNotEmpty() && !(r.nothing && !it.isBranch) }
    // Where this window cannot open the place itself, the path is here to copy.
    if (dest != null && a.onOpen == null) Text(breakable(dest.path), style = DsChatLog.CodeText.copy(color = DsColors.T2))
    DsFoot { size ->
        DsButton("Close", a.onClose, size)
        if (dest != null) {
            if (a.onOpen != null) DsButton("Open the folder", { a.onOpen.invoke(dest) }, size, variant = DsButtonVariant.Primary, icon = "folder")
            else DsButton("Copy the path", { a.onCopy(dest.path) }, size, variant = DsButtonVariant.Primary, icon = "copy")
        }
    }
}

/**
 * The sheet, live, for one chat (or terminal) on a PC. [onOpen] null: this
 * window cannot open Files (a bubble); the result then shows the path to copy.
 */
@Composable
fun PcPullRoute(api: CrundiClient, chatId: String, pcName: String, onOpen: ((PullDestination) -> Unit)?, onClose: () -> Unit) {
    var ui by remember(chatId) { mutableStateOf(PcPullUi(pc = pcName)) }
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    // When the server last said anything about this pull (the watch below).
    val heardAt = remember(chatId) { longArrayOf(System.currentTimeMillis()) }
    fun heardNow() { heardAt[0] = System.currentTimeMillis() }

    suspend fun askStatus() {
        try {
            val st = api.workers.pullStatus(chatId)
            heardNow()
            ui = PcPulls.status(ui, st)
        } catch (e: ApiException) {
            // No answer (offline, a server that is starting): not a failure of the pull. Asked again.
            ui = if (e.offline || e.signedOut || e.status >= 500) PcPulls.unanswered(ui) else PcPulls.gone(ui, errorText(e))
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            ui = PcPulls.unanswered(ui)
        }
    }
    suspend fun loadPreview() {
        ui = ui.copy(screen = PullScreen.Asking, last = null)
        val answer = try { Result.success(api.workers.pullPreview(chatId)) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { Result.failure(e) }
        // Read against the sheet as it is NOW: the answer can take a while, and a pull may have started meanwhile.
        ui = answer.fold({ PcPulls.previewArrived(ui, it) }, { PcPulls.previewFailed(ui, errorText(it)) })
    }
    LaunchedEffect(chatId) {
        ui = PcPulls.opened(ui, runCatching { api.workers.pullStatus(chatId) }.getOrNull())
        if (ui.screen is PullScreen.Asking) loadPreview()
    }
    // How it goes, as the server says it.
    LaunchedEffect(chatId) {
        api.events.changes("pc-pull").collect { ev -> PcPulls.fromEvent(ev.data, chatId)?.let { heardNow(); ui = PcPulls.event(ui, it) } }
    }
    // While a pull shows as going: when the stream says nothing for a while (it
    // may have dropped), ask the server how it is going.
    val going = ui.screen is PullScreen.Going
    LaunchedEffect(chatId, going) {
        if (!going) return@LaunchedEffect
        while (true) {
            delay(1000)
            if (PcPulls.mayAskStatus(ui) && System.currentTimeMillis() - heardAt[0] >= 4000) { heardNow(); askStatus() }
        }
    }
    // Back in front (the phone was locked, another app was open): ask at once.
    LifecycleResumeEffect(chatId) {
        if (PcPulls.mayAskStatus(ui)) scope.launch { askStatus() }
        onPauseOrDispose {}
    }
    fun start(all: Boolean) {
        val (leave, take) = (ui.screen as? PullScreen.Preview)?.let(PcPulls::choice) ?: (emptyList<String>() to emptyList())
        ui = PcPulls.starting(ui)
        heardNow()
        scope.launch {
            try {
                val p = api.workers.pullStart(chatId, leave, take, all)
                heardNow()
                if (p != null) ui = PcPulls.heard(ui, p) else { ui = PcPulls.startUnanswered(ui); askStatus() }
            } catch (e: ApiException) {
                // The request did not come back. The server may well have started: ask,
                // now and (the watch) again until it answers. Start is no longer on its way.
                if (e.offline || e.status >= 500) { ui = PcPulls.startUnanswered(ui); askStatus() } else ui = PcPulls.failed(ui, errorText(e))
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                ui = PcPulls.startUnanswered(ui)
                askStatus()
            }
        }
    }
    PcPullDialog(ui, PcPullActions(
        onTick = { path, on -> ui = PcPulls.tick(ui, path, on) },
        onBring = { start(all = false) },
        onBringAll = { start(all = true) },
        onCancel = {
            ui = PcPulls.cancelling(ui)
            scope.launch {
                // Nothing to cancel there any more, or no answer: the status says what became of it.
                val p = try { api.workers.pullCancel(chatId) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (e: Exception) { null }
                if (p != null) { heardNow(); ui = PcPulls.heard(ui, p) } else askStatus()
            }
        },
        onAgain = { scope.launch { loadPreview() } },
        onOpen = onOpen?.let { open -> { dest -> onClose(); open(dest) } },
        onCopy = { clipboard.setText(AnnotatedString(it)) },
        onClose = onClose,
    ))
}

/**
 * What "Open the folder" does in this window: the project's Files screen, at
 * the folder the work went to (a branch: its worktree). Null in a bubble,
 * which has no Files: the result shows the path to copy instead.
 */
@Composable
fun rememberPcPullOpen(): ((PullDestination) -> Unit)? {
    val host = mv.obitech.crundi.ui.shell.LocalHost.current
    val nav = mv.obitech.crundi.ui.nav.LocalNavigator.current
    val services = mv.obitech.crundi.ui.shell.LocalAppServices.current
    if (host.isBubble) return null
    return remember(nav, services) {
        { d: PullDestination ->
            val shell = services.shell.state.value
            if (d.project.isNotEmpty() && d.project != shell.currentProject && shell.projects.any { it.alias == d.project }) services.shell.selectProject(d.project)
            mv.obitech.crundi.ui.workspace.files.FilesOpen.open(d.project.ifEmpty { shell.currentProject.orEmpty() }, d.path)
            nav.area(mv.obitech.crundi.ui.shell.Area.Files)
        }
    }
}

/**
 * For a screen with a PC bar while the sheet is shut ("Hide", or a pull
 * someone started elsewhere): a pull seen going there is followed, and when
 * it ends [say] gets the words (and whether they are an error). Coming back
 * to the front, the server is asked how it ended.
 */
@Composable
fun PcPullFollow(api: CrundiClient, chatId: String, on: Boolean, pulling: Boolean, pcName: String, sheetOpen: Boolean, say: (String, Boolean) -> Unit) {
    if (!on || LocalInspectionMode.current) return
    val open = rememberUpdatedState(sheetOpen)
    val tell = rememberUpdatedState(say)
    val pc = rememberUpdatedState(pcName)
    val scope = rememberCoroutineScope()
    val seen = remember(chatId) { arrayOf("") }
    fun take(r: Pair<String, Pair<String, Boolean>?>) {
        seen[0] = r.first
        r.second?.let { (words, bad) -> if (!open.value) tell.value(words, bad) }
    }
    LaunchedEffect(chatId) {
        api.events.changes("pc-pull").collect { ev -> PcPulls.fromEvent(ev.data, chatId)?.let { take(PcPulls.follow(seen[0], it)) } }
    }
    // The chat says a pull is under way and none was seen here (the app was just opened): which one.
    LaunchedEffect(chatId, pulling) {
        if (pulling && seen[0].isEmpty()) runCatching { api.workers.pullStatus(chatId) }.getOrNull()?.takeIf { it.going }?.let { seen[0] = it.id }
    }
    LifecycleResumeEffect(chatId) {
        if (seen[0].isNotEmpty()) scope.launch { runCatching { api.workers.pullStatus(chatId) }.getOrNull()?.let { take(PcPulls.followStatus(seen[0], it, pc.value)) } }
        onPauseOrDispose {}
    }
}

// ─── Its own sizes ───

private val PullListMaxH = 420.dp
private const val PULL_LIST_SHARE = 0.4f
/** A file's size, so the sizes stand under each other. */
private val SizeMinW = 52.dp
