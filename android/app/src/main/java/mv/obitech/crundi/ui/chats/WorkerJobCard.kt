package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.ui.components.ownScrollBox
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.WorkerJob
import mv.obitech.crundi.ui.components.BadgeKind
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsStatusDot
import mv.obitech.crundi.ui.operations.Fmt
import mv.obitech.crundi.ui.operations.jobChip
import mv.obitech.crundi.ui.operations.jobDuration
import mv.obitech.crundi.ui.theme.DsChatCards
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/**
 * The line under a worker-job card's command, as the web's workerJobNode:
 * branch and short commit (or the source), "N of M files sent" for a copy,
 * the duration, and "N files back (X MB)".
 */
internal fun workerJobMeta(j: WorkerJob): String = listOfNotNull(
    if (!j.branch.isNullOrEmpty()) j.branch + (j.commit?.takeIf { it.isNotEmpty() }?.let { " " + it.take(7) } ?: "") else j.source?.ifEmpty { null },
    j.copy?.takeIf { it.files > 0 || it.sent > 0 }?.let { c -> "${c.sent} of ${c.files} file${if (c.files == 1) "" else "s"} sent" },
    j.durationMs?.takeIf { it > 0 }?.let { jobDuration(it) },
    j.artifacts?.takeIf { it.count > 0 }?.let { a -> "${a.count} file${if (a.count == 1) "" else "s"} back (${Fmt.bytes(a.bytes)})" },
).joinToString(" · ")

/** The PC job's state as its pill's dot: running --ok (live), done --ok, failed --bad, else --t3. */
internal fun jobDot(j: WorkerJob): DsDotKind = when (jobChip(j).second) {
    BadgeKind.Good -> DsDotKind.Ok
    BadgeKind.Bad -> DsDotKind.Bad
    else -> if (j.running) DsDotKind.Ok else DsDotKind.Idle
}

/**
 * A command a chat ran on one of the owner's PCs (worker_run), patched live
 * by the server (build spec 3, 3.2.2): "On Studio PC" and the state as a
 * pill with its dot, the command in mono, the meta line, the output's tail
 * following its end, where it was saved, and Cancel while it runs.
 */
@Composable
fun WorkerJobCard(e: ChatEntry, actions: EntryActions, busy: Boolean = false) {
    val j = e.workerJob
    DsTheme {
        Column(
            Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, chatCardBorder(e.id), DsDimens.ShapeCard)
                .padding(DsDimens.Hairline + DsDimens.CardPad),
            verticalArrangement = Arrangement.spacedBy(DsChatCards.Gap),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Text(
                    "On " + (j.worker?.ifEmpty { null } ?: j.workerId?.ifEmpty { null } ?: "a PC"),
                    style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                )
                if (j.state.isNotEmpty()) Row(
                    Modifier.background(DsColors.PillFill, DsDimens.ShapePill).padding(horizontal = DsChatCards.PillPadH, vertical = DsChatCards.PillPadV),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsChatCards.PillGap),
                ) {
                    // The live pulse only while it runs (nothing moves at rest).
                    DsStatusDot(jobDot(j), live = j.running)
                    Text(jobChip(j).first, style = DsType.Pill, maxLines = 1)
                }
            }
            if (j.command.isNotEmpty()) SelectionContainer {
                Text(j.command, style = DsChatCards.Code.copy(color = DsColors.T1), maxLines = 6, overflow = TextOverflow.Ellipsis)
            }
            val meta = workerJobMeta(j)
            if (meta.isNotEmpty()) Text(meta, style = DsType.Meta)
            if (j.error.isNotEmpty()) Text(j.error, style = DsType.Desc.copy(color = DsColors.Bad))
            if (j.notes.isNotEmpty()) Text(j.notes.joinToString("\n"), style = DsType.Desc)
            val tail = j.tail?.let(::stripAnsi)?.trimEnd()
            if (!tail.isNullOrEmpty()) {
                val scroll = rememberScrollState()
                // Kept at the end as the output grows, as the web's box.
                LaunchedEffect(tail, scroll.maxValue) { scroll.scrollTo(scroll.maxValue) }
                SelectionContainer {
                    Box(
                        Modifier.fillMaxWidth().heightIn(max = DsChatCards.TailMaxH).background(DsColors.Bg0, DsChatCards.ShapePre)
                            .ownScrollBox().verticalScroll(scroll).padding(horizontal = DsChatCards.PrePadH, vertical = DsChatCards.PrePadV),
                    ) {
                        Text(tail, style = DsChatCards.Code, softWrap = false, modifier = Modifier.horizontalScroll(rememberScrollState()))
                    }
                }
            }
            val saved = j.artifacts?.takeIf { it.count > 0 && it.path.isNotEmpty() }
            if (saved != null) SelectionContainer {
                Text("Saved on the server: " + saved.path, style = DsType.Desc)
            }
            if (j.running && j.job.isNotEmpty()) Row {
                DsButton("Cancel", { actions.cancelWorkerJob(e) }, variant = DsButtonVariant.Danger, small = true, icon = "stop", enabled = !busy)
            }
        }
    }
}
