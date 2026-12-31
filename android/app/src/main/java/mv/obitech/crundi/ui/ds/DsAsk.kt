package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import mv.obitech.crundi.api.model.GitPreview
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The question before losing something (build spec 7b, 1.1 and 4.2; the web's CrundiDS.ask, with the same
 * anatomy): the shared dialog (a sheet on the phone) with the title, the body and the note as sent, the lists
 * under the body (commits with hash and subject, files with their +/− or their size: eight shown, then "and 12
 * more"), then Cancel, which has the focus, and the button that repeats the verb (danger when it loses work). While the
 * answer runs it stays open and busy: the button spins, nothing closes it. When what was asked changed under it
 * (stale), the new question takes its place and says so.
 *
 * Shared: Git asks with it from the server's preview ([ask]); Files asks its own questions (Delete) with it.
 */

/**
 * One file under the question: its name, and what is known of it: the change's letter ("M", "A", "D", "U", "R", "!")
 * with its +/−, or, for a file of the disk, its kind's [icon] and its [size] in words.
 */
@Immutable data class DsAskFile(val name: String, val add: Int = 0, val del: Int = 0, val letter: String = "", val icon: String? = null, val size: String = "")

/** One commit under the question: its short hash, its subject and its day ("15 Dec"). */
@Immutable data class DsAskCommit(val short: String, val subject: String, val day: String = "")

/** A third answer, between Cancel and the button ("Discard" beside "Save and close"). */
@Immutable data class DsAskAlt(val label: String, val danger: Boolean = false)

/** What the question says, exactly as it is shown. */
@Immutable
data class DsAskSpec(
    val title: String,
    val body: String = "",
    val note: String = "",
    /** The button: it repeats the verb ("Discard", "Reset and discard"). */
    val confirm: String,
    val danger: Boolean = false,
    val files: List<DsAskFile> = emptyList(),
    val moreFiles: Int = 0,
    val commits: List<DsAskCommit> = emptyList(),
    val moreCommits: Int = 0,
    /** The files that will conflict. */
    val conflicts: List<String> = emptyList(),
    /** The question changed under the person since it was first shown. */
    val changed: Boolean = false,
    /** The button that keeps things as they are ("Stay" when leaving a page: ruling 28). */
    val cancel: String = "Cancel",
    /** Rows of words under the body (what stands in the way of a Remove: "Terminal Shell"), the web's ds-lose__n. */
    val things: List<String> = emptyList(),
    /** What each of [things] holds, quiet at its row's end (Clean up's "3 commits", F85); none: words alone. */
    val thingEnds: List<String> = emptyList(),
    /** Nothing to do but read it: [cancel] alone, no action (a refusal, something gone meanwhile). */
    val closeOnly: Boolean = false,
) {
    /** The files shown and the count of the rest ("and 12 more"; 0 for none). */
    val shownFiles get() = files.take(DsGitDimens.AskListMax)
    val restFiles get() = (files.size - DsGitDimens.AskListMax).coerceAtLeast(0) + moreFiles
    val shownCommits get() = commits.take(DsGitDimens.AskListMax)
    val restCommits get() = (commits.size - DsGitDimens.AskListMax).coerceAtLeast(0) + moreCommits
}

/** The words of the stale code (4.1), shown over a question that changed. */
const val ASK_CHANGED = "This changed since you were asked. Check it again"

/** A server's preview as the question, as sent (D3). [changed] after a `stale` answer. */
fun GitPreview.ask(changed: Boolean = false) = DsAskSpec(
    title = title,
    body = body,
    note = note,
    confirm = confirm.ifEmpty { "OK" },
    danger = danger,
    files = files.map { DsAskFile(it.file, it.add, it.del, askLetter(it.status)) },
    moreFiles = moreFiles,
    commits = commits.map { DsAskCommit(it.short, it.subject, askDay(it.date)) },
    moreCommits = moreCommits,
    conflicts = conflicts.orEmpty(),
    changed = changed,
)

private fun askLetter(status: String) = when (status) { "added" -> "A"; "deleted" -> "D"; "renamed" -> "R"; "untracked" -> "U"; "conflicted", "conflict" -> "!"; else -> "M" }

/** "15 Dec", with the year when it is not this one. */
private fun askDay(iso: String): String {
    val zone = ZoneId.systemDefault()
    val t = runCatching { OffsetDateTime.parse(iso).atZoneSameInstant(zone) }.getOrNull() ?: return ""
    val same = t.year == Instant.ofEpochMilli(System.currentTimeMillis()).atZone(zone).year
    return DateTimeFormatter.ofPattern(if (same) "d MMM" else "d MMM yyyy", Locale.ENGLISH).format(t)
}

/**
 * The question. [busy] while the answer runs: the button spins and the question cannot be closed. [error]: the
 * answer failed and the question stays, saying why. [alt]: a third answer beside Cancel, taken with [onAlt].
 */
@Composable
fun DsAsk(
    spec: DsAskSpec, onOk: () -> Unit, onCancel: () -> Unit, busy: Boolean = false, error: String? = null, phone: Boolean = dsPhone(),
    icon: String? = null, alt: DsAskAlt? = null, onAlt: () -> Unit = {},
    /** What the question carries besides its words (a box: "On origin too"), under the lists. */
    extra: (@Composable () -> Unit)? = null,
) {
    val dismiss = { if (!busy) onCancel() }
    DsDialog(dismiss, spec.title, closeButton = false, phone = phone) { DsAskBody(spec, onOk, dismiss, busy, error, icon, alt, onAlt, phone, extra) }
}

/** The question's inside (also what pictures draw inside a panel). */
@Composable
fun DsAskBody(
    spec: DsAskSpec, onOk: () -> Unit, onCancel: () -> Unit, busy: Boolean = false, error: String? = null,
    icon: String? = null, alt: DsAskAlt? = null, onAlt: () -> Unit = {}, phone: Boolean = dsPhone(), extra: (@Composable () -> Unit)? = null,
) {
    val cancel = remember { FocusRequester() }
    Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        // What went wrong, or changed, is said over the body.
        (error ?: if (spec.changed) ASK_CHANGED else null)?.let { DsAlertLine(DsAlertTone.Bad, it, icon = "alert-circle") }
        DsAskLists(spec, phone)
        if (spec.note.isNotEmpty()) Text(spec.note, style = DsType.Desc)
        extra?.invoke()
        // Close alone has the focus (F102): Enter only closes.
        if (spec.closeOnly) DsFoot(phone) { m ->
            LaunchedEffect(Unit) { runCatching { cancel.requestFocus() } }
            DsButton(spec.cancel, onCancel, m.focusRequester(cancel))
        }
        else DsAskButtons(spec.confirm, onOk, onCancel, danger = spec.danger, busy = busy, icon = icon, cancelFocus = cancel, phone = phone, alt = alt, onAlt = onAlt, cancel = spec.cancel)
    }
}

/**
 * Cancel, a third answer when there is one ([alt]), and the answer at a dialog's foot: at the end, 32 high; on the
 * phone they share the row, 40 high, equally where their words let them, as the web's .ds-dlg__foot. An [extra]
 * button goes before them (on the phone in a row of its own above). In a wide dialog they are its foot
 * ([DsDialogFoot]): under the body, never scrolled away. [cancelFocus]: Cancel takes the focus when they appear.
 */
@Composable
fun DsAskButtons(
    ok: String, onOk: () -> Unit, onCancel: () -> Unit, danger: Boolean = false, busy: Boolean = false, enabled: Boolean = true, icon: String? = null,
    cancelFocus: FocusRequester? = null, phone: Boolean = dsPhone(), alt: DsAskAlt? = null, onAlt: () -> Unit = {}, cancel: String = "Cancel",
    extra: (@Composable () -> Unit)? = null,
) = DsFoot(phone, start = extra) { tall ->
    if (cancelFocus != null) LaunchedEffect(Unit) { runCatching { cancelFocus.requestFocus() } }
    DsButton(cancel, onCancel, if (cancelFocus != null) tall.focusRequester(cancelFocus) else tall, enabled = !busy)
    if (alt != null) DsButton(alt.label, onAlt, tall, variant = if (alt.danger) DsButtonVariant.Danger else DsButtonVariant.Default, enabled = !busy)
    DsButton(ok, onOk, tall, variant = if (danger) DsButtonVariant.Danger else DsButtonVariant.Primary, busy = busy, enabled = enabled, icon = icon)
}

/**
 * A dialog's or a form sheet's foot, the web's .ds-dlg__foot: its [buttons] at the end, 32 high; on the phone 40 high
 * and sharing the width (one button takes all of it). Each button takes the modifier it is given. [start] goes before
 * them (on the phone in a row of its own above). In a wide dialog it is the foot that stays under the body.
 */
@Composable
fun DsFoot(phone: Boolean = dsPhone(), modifier: Modifier = Modifier, start: (@Composable () -> Unit)? = null, buttons: @Composable (Modifier) -> Unit) = DsDialogFoot {
    val foot = modifier.fillMaxWidth().padding(top = DsDimens.S1, bottom = DsDimens.S2)
    if (phone) {
        start?.invoke()
        DsFootShare(foot) { buttons(Modifier.heightIn(min = DsDimens.HField)) }
    } else Row(foot, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        start?.invoke(); Spacer(Modifier.weight(1f)); buttons(Modifier)
    }
}

/** A row its children share equally; one whose words need more takes what they need, and one that does not fit goes on to a next row (flex: 1 1 0, wrapping). */
@Composable
internal fun DsFootShare(modifier: Modifier, minHeight: Dp = 0.dp, content: @Composable () -> Unit) = Layout(content, modifier) { all, c ->
    val gap = DsDimens.S2.roundToPx()
    val need = all.map { it.maxIntrinsicWidth(Constraints.Infinity).coerceAtMost(c.maxWidth) }
    val lines = ArrayList<List<Int>>()
    var line = ArrayList<Int>()
    for (i in all.indices) {
        if (line.isNotEmpty() && line.sumOf { need[it] } + need[i] + gap * line.size > c.maxWidth) { lines += line; line = ArrayList() }
        line += i
    }
    if (line.isNotEmpty()) lines += line
    val placed = lines.map { l ->
        val wide = askShares(l.map { need[it] }, c.maxWidth - gap * (l.size - 1))
        l.mapIndexed { n, i -> all[i].measure(Constraints(minWidth = wide[n], maxWidth = wide[n], minHeight = minHeight.roundToPx())) }
    }
    val high = placed.map { l -> l.maxOf { it.height } }
    layout(c.maxWidth, high.sum() + gap * (high.size - 1).coerceAtLeast(0)) {
        var y = 0
        placed.forEachIndexed { n, l -> var x = 0; l.forEach { it.placeRelative(x, y); x += it.width + gap }; y += high[n] + gap }
    }
}

/** [room] in equal shares, but none less than it [need]s. */
internal fun askShares(need: List<Int>, room: Int): List<Int> {
    val out = arrayOfNulls<Int>(need.size)
    while (true) {
        val left = need.indices.filter { out[it] == null }
        if (left.isEmpty()) break
        val share = (room - out.sumOf { it ?: 0 }) / left.size
        val over = left.filter { need[it] > share }
        if (over.isEmpty()) { left.forEach { out[it] = share }; break }
        over.forEach { out[it] = need[it] }
    }
    return out.map { it ?: 0 }
}

/**
 * The question's body and its lists: the commits with hash, subject and day, the files with their letter and +/−, or
 * their icon and size, then the files that will conflict (also the forms' that show a preview). Each list is the web's
 * ds-lose: a box on --bg0 of rows 28 high (32 on the phone), eight, then "and 12 more".
 */
@Composable
fun DsAskLists(spec: DsAskSpec, phone: Boolean = dsPhone()) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        if (spec.body.isNotEmpty()) Text(spec.body, style = DsType.Desc)
        if (spec.things.isNotEmpty()) AskList((spec.things.size - DsGitDimens.AskListMax).coerceAtLeast(0)) {
            spec.things.take(DsGitDimens.AskListMax).forEachIndexed { i, t ->
                AskRow(phone) {
                    Text(t, style = DsType.Control, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    spec.thingEnds.getOrNull(i)?.takeIf { it.isNotEmpty() }?.let { Text(it, style = DsType.Meta, maxLines = 1, softWrap = false) }
                }
            }
        }
        if (spec.shownCommits.isNotEmpty()) AskList(spec.restCommits) {
            for (c in spec.shownCommits) AskRow(phone) {
                Text(c.short, style = DsGitDimens.AskRowMono.copy(color = DsColors.T2), maxLines = 1, softWrap = false)
                Text(c.subject, style = DsType.Control, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                if (c.day.isNotEmpty()) Text(c.day, style = DsType.Meta, maxLines = 1, softWrap = false)
            }
        }
        if (spec.shownFiles.isNotEmpty()) AskList(spec.restFiles) { for (f in spec.shownFiles) AskFileRow(f, phone) }
        if (spec.conflicts.isNotEmpty()) {
            Text(if (spec.conflicts.size == 1) "This file will conflict:" else "These files will conflict:", style = DsType.Desc)
            AskList((spec.conflicts.size - DsGitDimens.AskListMax).coerceAtLeast(0)) { for (f in spec.conflicts.take(DsGitDimens.AskListMax)) AskFileRow(DsAskFile(f), phone) }
        }
    }
}

@Composable
private fun AskFileRow(f: DsAskFile, phone: Boolean) = AskRow(phone) {
    if (f.icon != null) DsIcon(f.icon, size = DsDimens.BtnIcon, tint = DsColors.T3)
    else if (f.letter.isNotEmpty()) Text(
        f.letter, maxLines = 1, softWrap = false, modifier = Modifier.width(DsDimens.S3),
        style = DsGitDimens.AskRowMono.copy(color = when (f.letter) { "A", "U" -> DsColors.Ok; "D" -> DsColors.Bad; "!" -> DsColors.Warn; else -> DsColors.T2 }),
    )
    Text(f.name, style = DsGitDimens.AskRowMono.copy(color = DsColors.T1), maxLines = 1, overflow = TextOverflow.MiddleEllipsis, modifier = Modifier.weight(1f))
    if (f.size.isNotEmpty()) Text(f.size, style = DsGitDimens.AskRowMono, maxLines = 1, softWrap = false)
    DiffFigures(f.add, f.del)
}

@Composable
private fun AskList(rest: Int, rows: @Composable () -> Unit) = Column(
    Modifier.fillMaxWidth().background(DsColors.Bg0, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl).padding(vertical = DsDimens.S1),
) {
    rows()
    if (rest > 0) Text("and $rest more", style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S1))
}

@Composable
private fun AskRow(phone: Boolean, content: @Composable RowScope.() -> Unit) = Row(
    Modifier.fillMaxWidth().heightIn(min = if (phone) DsDimens.HCtl else DsDimens.HSm).padding(horizontal = DsDimens.S3),
    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), content = content,
)
