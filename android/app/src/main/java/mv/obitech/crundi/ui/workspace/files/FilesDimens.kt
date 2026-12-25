package mv.obitech.crundi.ui.workspace.files

import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** The Files tab's sizes, number for number with the web's files.css (build spec 7b, 7.2). */
object FilesDimens {
    /** From here, of the tab's own width, the list and the open files stand side by side: the Git tab's number. */
    val Wide = mv.obitech.crundi.ui.ds.DsGitDimens.WideMin
    val LeftW = 400.dp
    val SearchW = 320.dp

    // A row: 28 high at a mouse's density, 48 on the phone with a hairline under it.
    val Row = DsDimens.HSm
    val RowPhone = DsDimens.HRow
    val RowIcon = 14.dp
    val RowIconPhone = 18.dp
    val Indent = 16.dp
    val Toggle = 16.dp
    val ToggleIcon = 12.dp
    val GuideX = 14.dp
    val BarW = 2.dp
    val BarInset = 6.dp
    const val CutAlpha = .45f
    const val HitAlpha = .34f
    const val FindAlpha = .24f
    const val FindHereAlpha = .5f
    val HitShape = RoundedCornerShape(2.dp)
    /** The "…" of a phone's row: 32 wide to touch. */
    val MoreW = 32.dp

    val Foot = DsDimens.HRow
    val FootMeter = 72.dp
    val ActIcon = 20.dp

    val Tabs = DsDimens.HField
    val Tab = DsDimens.HSm
    val TabMax = 240.dp
    val TabPadStart = 10.dp
    val TabGap = 6.dp
    val Dirty = 6.dp
    val DirtyShape = CircleShape
    val Band = DsDimens.HField
    val EmptyIcon = 20.dp

    // The code: mono 12 on lines of 20, 8 over it and 24 under.
    val CodeText = 12.sp
    val CodeLine = 20.sp
    val CodeTop = 8.dp
    val CodeBottom = 24.dp
    val CodeNumbers = 40.dp
    val CodeNumberEnd = 4.dp
    val CodeEnd = 12.dp
    /** One mono character's width at 12. */
    val CodeChar = 7.2.sp

    val ZoomPct = 56.dp
    val PdfGap = DsDimens.S3
    /** How near an edge a dragged row makes the list move. */
    val DragEdge = 48.dp
    val GhostMax = 280.dp

    val Name = DsType.Control
    val NamePhone = DsType.Control.copy(fontSize = 14.sp, lineHeight = 19.6.sp)
    val Sub = DsType.Meta
    val Size = DsType.Meta.merge(DsType.Figures)
    val HeadName = DsType.Label.copy(fontSize = 14.sp, lineHeight = 18.9.sp)
    val HeadSub = DsType.Meta.copy(lineHeight = 16.2.sp)
    val Code: TextStyle = DsType.Control.merge(DsType.Figures).copy(
        fontSize = CodeText, lineHeight = CodeLine, color = DsColors.T1,
        lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None), letterSpacing = 0.em,
    )
}
