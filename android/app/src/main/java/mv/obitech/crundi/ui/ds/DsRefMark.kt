package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A ref's mark (the web's gt-ref; build spec 7b, G6 and G7): a mono 11 / 500 tag with a hairline in --line-2 and an
 * 11 icon. The branch the head is on is filled --t1 with a check; a branch git-branch, a remote branch cloud, a tag
 * tag, a detached HEAD git-commit. Second parts, each after a --line-2 hairline in --t3: [remote], its upstream
 * stands on the same commit (a cloud, "Level with origin/x"); [worktree], the branch is checked out in another
 * worktree (layers and the folder's name: "hotfix/refund | harbour-hotfix"). [title] is read to a screen reader.
 */
@Composable
fun DsRefMark(
    name: String, kind: String, modifier: Modifier = Modifier, current: Boolean = false,
    worktree: String? = null, remote: String? = null, title: String? = null,
) {
    val icon = when {
        current -> "check"
        kind == "remote" -> "cloud"
        kind == "tag" -> "tag"
        kind == "head" -> "git-commit"
        else -> "git-branch"
    }
    // A remote branch and a tag are quieter than a branch (F112).
    val fg = if (current) DsColors.Bg0 else if (kind == "remote" || kind == "tag") DsColors.T3 else DsColors.T2
    val second = if (current) DsColors.Bg0 else DsColors.T3
    val text = DsType.MonoSmall.copy(color = fg, fontSize = DsPlanningDimens.TagText, fontWeight = FontWeight.Medium)
    Row(
        modifier
            .widthIn(max = DsGitDimens.RefMax)
            .height(IntrinsicSize.Min)
            .then(if (current) Modifier.background(DsColors.T1, DsPlanningDimens.TagShape) else Modifier.border(DsDimens.Hairline, DsColors.Line2, DsPlanningDimens.TagShape))
            .padding(horizontal = DsGitDimens.RefPadH)
            .semantics {
                contentDescription = listOfNotNull(
                    name, if (current) "checked out" else null, remote?.let { "level with $it" }, title ?: worktree?.let { "checked out in $it" },
                ).joinToString(", ")
            },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
    ) {
        DsIcon(icon, size = DsGitDimens.RefIcon, tint = fg, modifier = Modifier.padding(vertical = DsGitDimens.RefPadV))
        Text(name, style = text, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false).padding(vertical = DsGitDimens.RefPadV))
        if (remote != null) RefPart(second) { DsIcon("cloud", size = DsGitDimens.RefIcon, tint = second) }
        if (worktree != null) RefPart(second) {
            DsIcon("layers", size = DsGitDimens.RefIcon, tint = second)
            Text(worktree, style = text.copy(color = second), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** A mark's second part: a hairline before it, the height of the mark. */
@Composable
private fun RowScope.RefPart(color: androidx.compose.ui.graphics.Color, content: @Composable RowScope.() -> Unit) {
    Box(Modifier.width(DsDimens.Hairline).fillMaxHeight().background(if (color == DsColors.Bg0) DsColors.Bg0.copy(alpha = .4f) else DsColors.Line2))
    Row(Modifier.padding(vertical = DsGitDimens.RefPadV), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), content = content)
}
