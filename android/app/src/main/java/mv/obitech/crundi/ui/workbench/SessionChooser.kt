package mv.obitech.crundi.ui.workbench

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.foundation.layout.offset
import androidx.compose.ui.Alignment
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import mv.obitech.crundi.ui.ds.DsButtonFlow
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.ds.ParkedCardModel
import mv.obitech.crundi.ui.ds.dsGhostLead
import java.time.Instant
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToLong
import mv.obitech.crundi.api.model.NewChat
import mv.obitech.crundi.api.model.ResumableSession
import mv.obitech.crundi.api.model.longTokensOf
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsChatIcon
import mv.obitech.crundi.ui.ds.DsContextMeter
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsLongNote
import mv.obitech.crundi.ui.ds.DsRow2
import mv.obitech.crundi.ui.ds.DsSheetGroup
import mv.obitech.crundi.ui.ds.DsTokenGauge
import mv.obitech.crundi.ui.ds.ParkedMode
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * Choosing a conversation (the web's openSessionChooser / renderChatResume /
 * renderHeavyChoice). Every Claude launch asks first: a new session, or an
 * earlier one in this project, in the mode of the button that was pressed.
 * One open elsewhere still opens: the server forks it, so it arrives as a copy.
 */

/** A Claude launch waiting on the person's choice; [heavy] when the heavy choice is showing. */
data class SessionChooser(
    val pendingKey: String,
    val mode: LaunchMode,
    val list: List<ResumableSession>,
    /** Why the list did not load; New session is still offered. */
    val failed: String? = null,
    val heavy: ResumableSession? = null,
    /** The list is still coming (opened after [CHOOSER_SLOW_MS]): "Loading earlier conversations" in the rows' place. */
    val loading: Boolean = false,
)

/** The chooser opens before its list has come only after this long (the web's 250). */
const val CHOOSER_SLOW_MS = 250L
/** The rows at most (the web's 30). */
const val CHOOSER_ROWS = 30
/** The chooser's rows' place while the list comes. */
const val CHOOSER_LOADING = "Loading earlier conversations"

/** Past this a conversation is heavy (the web's 100000; exactly 100k is not). */
const val HEAVY_TOKENS = 100_000L

/** Long by its size (O2): the server's `long.tokens`, or past [HEAVY_TOKENS] on a server without "parked-gauge". */
val ResumableSession.heavy get() = longTokensOf(long) ?: (tokens > HEAVY_TOKENS)

val LaunchMode.isChat get() = this == LaunchMode.Chat || this == LaunchMode.ChatSkip

/** The chooser's name for each mode (the web's CR_MODE_LABEL): a skip mode remembered from before reads as its plain twin (3.12). */
val LaunchMode.chooserLabel get() = when (this) {
    LaunchMode.Chat, LaunchMode.ChatSkip -> "Chat"
    LaunchMode.Terminal, LaunchMode.TerminalSkip -> "Terminal"
    LaunchMode.Shell -> label
}

/** "142.0k tokens", or the file's size when the tokens are not known. */
fun sessionSize(s: ResumableSession): String =
    if (s.tokens != 0L) "%.1fk tokens".format(Locale.ROOT, s.tokens / 1000.0)
    else "${max(1L, (s.sizeBytes / 1024.0).roundToLong())} KB"

/**
 * How long ago, as the web's chooser says it: just now, 5m ago, 3h ago while under a day, then by local
 * calendar days 1d ago to 6d ago, else "28 Nov" ("28 Nov 2025" another year).
 */
fun relTime(iso: String, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): String {
    val t = runCatching { Instant.parse(iso).toEpochMilli() }.getOrNull() ?: return ""
    if (t == 0L) return ""
    val ms = max(0L, now - t)
    if (ms < 60_000) return "just now"
    if (ms < 3_600_000) return "${ms / 60_000}m ago"
    if (ms < 86_400_000) return "${ms / 3_600_000}h ago"
    val d = Instant.ofEpochMilli(t).atZone(zone).toLocalDate()
    val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
    val days = ChronoUnit.DAYS.between(d, today).coerceAtLeast(1)
    return if (days < 7) "${days}d ago" else ParkedCardModel.dayMonth(d, today)
}

/** The chooser's second line of a row (3.4): short id, how long ago, the model's name when known: "1a2b3c4d · 3h ago · Opus 5.5". */
fun chooserSub(s: ResumableSession, now: Long = System.currentTimeMillis()): String =
    listOf(s.id.take(8), chooserWhen(s, now)).filter { it.isNotEmpty() }.joinToString(" · ")

/** The part of [chooserSub] after the id (drawn in sans; the id alone is mono): "3h ago · Opus 5.5". */
fun chooserWhen(s: ResumableSession, now: Long = System.currentTimeMillis()): String =
    listOf(relTime(s.updatedAt, now), s.modelName).filter { it.isNotEmpty() }.joinToString(" · ")

/** A row's title, or the web's words for one without. */
fun chooserTitle(s: ResumableSession): String = s.title.ifBlank { "Untitled conversation" }

/** What the chooser's dialog says under its title. */
const val CHOOSER_DESC = "A new conversation, or an earlier one from this project"
/** After a row's second line when the conversation is open elsewhere (the server forks it). */
const val OPEN_ELSEWHERE = "Open elsewhere, opens a copy"

/**
 * The body of a new chat (the web's launchTerminal chatBody): skip
 * permissions and the session's way of starting, with the titles the web gives.
 */
fun chatLaunch(project: String, mode: LaunchMode, sessionMode: String?, resumeId: String?): NewChat {
    val skip = mode == LaunchMode.ChatSkip
    var title: String? = if (skip) "Chat (skip perms)" else null
    var how: String? = null
    var id: String? = null
    if (sessionMode != null) {
        how = sessionMode
        if (!resumeId.isNullOrEmpty()) id = resumeId
        if (sessionMode == "compact") title = "Chat (compacted)"
        else if (sessionMode == "new") title = "Chat (new)"
    } else if (!resumeId.isNullOrEmpty()) {
        how = "resume"; id = resumeId; title = "Chat (resumed)"
    }
    return NewChat(project = project, title = title, skipPermissions = skip.takeIf { it }, sessionMode = how, resumeId = id)
}

/**
 * The chooser (build spec 4, 3.4; the web's shl-cr): a dialog in the middle of a tablet, a bottom sheet on a
 * phone, "Open Chat" or "Open Terminal" and its description, New session, then the project's earlier
 * conversations; or a long one's step. Back, Esc, the x, the scrim cancel it.
 */
@Composable
fun SessionChooserDialog(c: SessionChooser, onNew: () -> Unit, onPick: (ResumableSession) -> Unit, onResume: (ResumableSession, String) -> Unit, onBack: () -> Unit, onCancel: () -> Unit) {
    DsTheme {
        // The long step has no description line (the web's).
        DsDialog(onCancel, "Open " + c.mode.chooserLabel, description = CHOOSER_DESC.takeIf { c.heavy == null }) {
            SessionChooserBody(c, onNew, onPick, onResume, onBack)
        }
    }
}

/** The chooser on its panel, without the window (what the pictures draw at a tablet's width). */
@Composable
fun SessionChooserCard(
    c: SessionChooser,
    onNew: () -> Unit = {},
    onPick: (ResumableSession) -> Unit = {},
    onResume: (ResumableSession, String) -> Unit = { _, _ -> },
    onBack: () -> Unit = {},
    onCancel: () -> Unit = {},
    modifier: Modifier = Modifier,
    now: Long = System.currentTimeMillis(),
) {
    DsTheme {
        DsDialogPanel("Open " + c.mode.chooserLabel, onCancel, modifier, CHOOSER_DESC.takeIf { c.heavy == null }) { SessionChooserBody(c, onNew, onPick, onResume, onBack, now) }
    }
}

/** The list, or the long step: the same on the dialog and the sheet. */
@Composable
fun ColumnScope.SessionChooserBody(
    c: SessionChooser,
    onNew: () -> Unit,
    onPick: (ResumableSession) -> Unit,
    onResume: (ResumableSession, String) -> Unit,
    onBack: () -> Unit,
    now: Long = System.currentTimeMillis(),
) {
    val h = c.heavy
    if (h != null) { LongStep(h, onResume, onBack); return }
    DsRow2(
        "New session", onNew, Modifier.testTag("cr-new"), sub = "Start a fresh conversation", chevron = false,
        status = { DsIcon("plus", size = DsDimens.BtnIcon, tint = DsColors.T1) },
    )
    when {
        c.loading -> Row(
            Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2, vertical = DsDimens.S3).semantics { liveRegion = LiveRegionMode.Polite }.testTag("cr-loading"),
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalAlignment = Alignment.CenterVertically,
        ) {
            DsSpinner()
            Text(CHOOSER_LOADING, style = DsType.Desc)
        }
        c.failed != null -> Text(
            "Could not load earlier conversations: " + c.failed, style = DsType.Desc,
            modifier = Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2, vertical = DsDimens.S3).semantics { liveRegion = LiveRegionMode.Assertive },
        )
        else -> {
            if (c.list.isNotEmpty()) DsSheetGroup("Earlier in this project", padH = DsDimens.S2)
            for (s in c.list.take(CHOOSER_ROWS)) DsRow2(
                // The whole title, however long (the web's), the id alone in mono.
                chooserTitle(s), { onPick(s) }, sub = chooserWhen(s, now), subMonoLead = s.id.take(8), subTail = OPEN_ELSEWHERE.takeIf { s.inUse },
                nameMaxLines = Int.MAX_VALUE, chevron = false,
                status = { if (s.icon?.name.isNullOrEmpty()) DsIcon("message-square", size = DsDimens.ChatIconSm, tint = DsColors.T2) else DsChatIcon(s.icon, size = DsDimens.ChatIconSm, tint = DsColors.T2) },
                // The context meter and its figure (O3): --warn past 100k is how a long one shows (the figure alone
                // with no window known); its size when the tokens are not known.
                trailing = {
                    if (s.tokens > 0) DsContextMeter(s.tokens, s.window, s.compactAt, warnFigure = s.heavy)
                    else Text(sessionSize(s), style = DsType.Meta.merge(DsType.Figures), maxLines = 1, softWrap = false)
                },
            )
        }
    }
}

/**
 * A long conversation in Chat mode (the card's words): Back, its title, the full gauge against its model,
 * the note, then Compact and resume (primary) and Resume. A terminal never comes here (its CLI asks).
 */
@Composable
private fun LongStep(s: ResumableSession, onResume: (ResumableSession, String) -> Unit, onBack: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S1)) {
        // A ghost that starts the column: its arrow on the content's edge (owner, 13 Dec).
        DsButton(
            "Back to the list", onBack, Modifier.offset(x = -dsGhostLead()), variant = DsButtonVariant.Ghost, small = true, icon = "arrow-left",
            hint = "Back to the list",
        )
        Row(Modifier.padding(top = DsDimens.S2), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            if (!s.icon?.name.isNullOrEmpty()) DsChatIcon(s.icon, size = DsDimens.ChatIconSm, tint = DsColors.T1)
            Text(chooserTitle(s), style = DsType.Label)
        }
        DsTokenGauge(s.tokens, s.window, s.compactAt, s.modelName, Modifier.padding(top = DsDimens.S3))
        DsLongNote(Modifier.padding(top = DsDimens.S2))
        if (s.inUse) Text(OPEN_ELSEWHERE, style = DsType.Desc, modifier = Modifier.padding(top = DsDimens.S2))
        DsButtonFlow(Modifier.padding(top = DsDimens.S3)) {
            DsButton(ParkedMode.label(ParkedMode.COMPACT), { onResume(s, ParkedMode.COMPACT) }, variant = DsButtonVariant.Primary, small = true)
            DsButton(ParkedMode.label(ParkedMode.RESUME), { onResume(s, ParkedMode.RESUME) }, small = true, icon = "play")
        }
    }
}
