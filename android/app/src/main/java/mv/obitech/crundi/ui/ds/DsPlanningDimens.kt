package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.ui.theme.DsDimens

/*
 * The sizes of the planning components (build spec 7a, 1.2 and 1.3): the list row, the section head, the screen
 * bar and its breadcrumb, the segmented control's icon and count, the stat tile, the tree, the card with a head
 * and rows, the checkbox, the mono tag, the meter line, the issues pill, the edged pills, the unread dot and the
 * field sizes. Number for number with the web's ds.css and with scripts/fixtures/planning-components.json (the
 * copy in test resources; DsPlanningTest holds both). A size one component uses is still here, so a design answer
 * changes one line.
 */

object DsPlanningDimens {
    // ds-lrow: grid 16 · 1fr · auto, gap 0 12, padding 6 8, min 44 (56 on the phone), radius 8.
    val LrowLead = 16.dp
    val LrowGap = DsDimens.S3
    val LrowPadV = 6.dp
    val LrowPadH = DsDimens.S2
    val LrowMin = DsDimens.Touch
    val LrowMinPhone = 56.dp
    val LrowShape = DsDimens.ShapeCtl
    val LrowLeadIcon = 14.dp
    val LrowIdGap = DsDimens.S2
    val LrowSelBar = 2.dp
    val LrowName = 13.sp
    val LrowNamePhone = 15.sp
    val LrowSub = 12.sp
    val LrowSubPhone = 13.sp
    val LrowRt = 12.sp

    // ds-sect: 32 high (48 on the phone, with a hairline under), a 12 chevron turned -90 when folded, 8 under it.
    val SectH = DsDimens.HCtl
    val SectHPhone = DsDimens.HRow
    val SectChev = 12.dp
    const val SectFoldTurn = -90f
    const val SectFoldMs = 120
    val SectBelow = DsDimens.S2
    val SectGap = DsDimens.S2
    val SectText = 12.sp
    val SectTextPhone = 15.sp
    val SectCountPhone = 13.sp

    // ds-bar and ds-crumbs: 48, padding 0 12 0 16, gap 12; crumbs a 15 icon, 13 words 8 apart; the meta 12, 16 apart,
    // 1 by 20 separators.
    val BarH = DsDimens.HRow
    val BarPadStart = DsDimens.S4
    val BarPadEnd = DsDimens.S3
    val BarGap = DsDimens.S3
    // The factory bars fold by their own width, so the names keep their room (the web's ff-bar): first the words of Open
    // all and Close all and the limits ("of 8:00:00"), then the handoffs and the issues' words, last the figures,
    // "Saved" and the words of Start.
    val BarFold = 1240.dp
    val BarFoldMore = 1040.dp
    val BarFoldMost = 860.dp
    val CrumbIcon = 15.dp
    val CrumbGap = DsDimens.S2
    val CrumbText = 13.sp
    val BarMetaGap = DsDimens.S4
    val BarMetaText = 12.sp
    val BarSepW = 1.dp
    val BarSepH = 20.dp

    // ds-seg__ic, __n, --full: a 13 icon 6 before the word, the count 6 after; on the phone items 32 high at 13.
    val SegIcon = 13.dp
    val SegIconGap = 6.dp
    val SegCountGap = 6.dp
    val SegItemHPhone = DsDimens.HCtl
    val SegTextPhone = 13.sp

    // ds-stat: 8 by 12, radius 8, a hairline; the label 12 over a mono 13 / 500 figure (18 large); ds-stats a grid
    // of 3, 8 apart.
    val StatPadV = DsDimens.S2
    val StatPadH = DsDimens.S3
    val StatShape = DsDimens.ShapeCtl
    val StatKey = 12.sp
    val StatValue = 13.sp
    val StatValueLg = 18.sp
    val StatValueLgLine = 23.4.sp                // 18 at 1.3, as the web's ds-stat--lg
    val StatOf = 12.sp
    val StatsGap = DsDimens.S2
    const val StatsColumns = 3

    // ds-tree and ds-tn: rows min 44 (48 on the phone) between hairlines, padding 4 2; the toggle column 20 with a
    // 16 chevron, 8 to the name; the name 13 / 500 (14 on the phone) behind a 14 icon 6 away, its kind 12.5 6
    // after; the line under it 12 (13 on the phone); the state 12.5; 16 of indent a level, one guide a level at
    // 9 + 16 (level - 1); a department's open rows on the accent at 4%; not started at 55%; the focus ring drawn
    // 2 inside.
    val TreeRowMin = DsDimens.Touch
    val TreeRowMinPhone = DsDimens.HRow
    val TreePadV = 4.dp
    val TreePadH = DsDimens.S05
    val TreeToggle = 20.dp
    val TreeChev = 16.dp
    val TreeGap = DsDimens.S2
    val TreeIcon = 14.dp
    val TreeIconGap = 6.dp
    val TreeKindGap = 6.dp
    val TreeName = 13.sp
    val TreeNamePhone = 14.sp
    val TreeKind = 12.5.sp
    val TreeSub = 12.sp
    val TreeSubPhone = 13.sp
    val TreeRt = 12.5.sp
    val TreeRtGap = DsDimens.S2
    val TreeIndent = 16.dp
    val TreeGuideFirst = 9.dp
    const val TreeDeptTint = .04f
    const val TreeIdleAlpha = .55f
    val TreeFocusInset = 2.dp

    // ds-card--list: no padding of its own; head 40, 0 12, 13 / 500 with a mono count; rows min 48 (52 on the
    // phone), an 18 icon column 8 from the words, padding 6 12, hairlines between; --warn's edge at 35%.
    val LcardHead = 40.dp
    val LcardPadH = DsDimens.S3
    val LcardRowMin = DsDimens.HRow
    val LcardRowMinPhone = 52.dp
    val LcardRowIcon = 18.dp
    val LcardRowGap = DsDimens.S2
    val LcardRowPadV = 6.dp
    const val LcardWarnEdge = .35f

    // ds-check: 16, radius 4, a --line-2 edge; on, a --t1 fill and a 12 tick (stroke 2) in --bg0; the label
    // 12.5 --t2, 8 away; a 44 reach on touch.
    val CheckBox = 16.dp
    val CheckShape = RoundedCornerShape(4.dp)
    val CheckTick = 12.dp
    const val CheckTickStroke = 2f
    val CheckLabelGap = DsDimens.S2
    val CheckTouch = DsDimens.Touch

    // ds-tag: mono 11 / 500 --t2, padding 2 4, radius 4, a --line-2 edge.
    val TagPadV = DsDimens.S05
    val TagPadH = DsDimens.S1
    val TagShape = RoundedCornerShape(4.dp)
    val TagText = 11.sp
    /** A tag's icon (DsTag's icon) and the room after it: 12 and 3, as the web's .mm-tag. */
    val TagIcon = 12.dp
    val TagIconGap = 3.dp

    // ds-mline: 6 high, radius 3, --bg3; a 2 wide --t1 mark 3 above and below; --seg 2 apart.
    val MlineH = 6.dp
    val MlineShape = RoundedCornerShape(3.dp)
    val MlineMarkW = 2.dp
    val MlineMarkOut = 3.dp
    val MlineSegGap = 2.dp
    val MlineSegShape = RoundedCornerShape(2.dp)

    // ds-issues: 28, 0 8, radius 8, a --line-2 edge, no fill, 12; the groups 8 apart, each a 13 icon, a mono
    // count and the word 4 apart.
    val IssuesH = DsDimens.HSm
    val IssuesPadH = DsDimens.S2
    val IssuesIcon = 13.dp
    val IssuesGroupGap = DsDimens.S2
    val IssuesPartGap = DsDimens.S1

    // ds-pill--edge, --off, --dash: as the pill (24, 0 8, radius 6, 12), a 12 icon 6 before; --dash's edge the
    // accent at 40%.
    val PillIcon = 12.dp
    val PillIconGap = 6.dp
    /** A pill's remove (ds-pill__x): 16 square, 4 into the pill's end padding. */
    val PillX = 16.dp
    /** The canvas's minimap (React Flow's MiniMap): 200 by 150, --bg0 at 70% outside the view. */
    val MiniW = 200.dp
    val MiniH = 150.dp
    const val MiniMask = .7f
    val PillXPull = 4.dp
    const val PillDashAlpha = .4f
    val PillDash = 3.dp
    val PillDashGap = 2.dp

    // Fields: ds-field--32 (13) and --28 (12.5), 12 at the start and 8 at the end; the select's 12 chevron; the
    // label 12 --t2 8 over its field; the area radius 12, padding 12 (8 12 in a side panel), 12.5 / 1.6; the note
    // 12 --t3 at the end.
    val Field32 = DsDimens.HCtl
    val Field28 = DsDimens.HSm
    val FieldText32 = 13.sp
    val FieldText28 = 12.5.sp
    val FieldPadStart = DsDimens.S3
    val FieldPadEnd = DsDimens.S2
    val FieldChev = 12.dp
    val FieldLabelGap = DsDimens.S2
    val FieldLabel = 12.sp
    /** A text area's corners: a field's 8, as the fields beside it (UAT 7c, part 1 line 4). */
    val AreaShape = DsDimens.ShapeField
    val AreaPad = DsDimens.S3
    val AreaPadPanelV = DsDimens.S2
    val AreaPadPanelH = DsDimens.S3
    val AreaText = 12.5.sp
    const val AreaLine = 1.6f
    val FieldNote = 12.sp

    // ds-dot--unread: 6, the accent.
    val UnreadDot = DsDimens.Dot

    // ds-opt (Option tile): at least 56, the title 13 / 1.3 over the description 12 / 1.4, disabled at half.
    val OptMinH = 56.dp
    val OptTitleLine = (13 * 1.3).sp
    val OptDescLine = (12 * 1.4).sp
    const val OptDisabledAlpha = .5f
    // ds-mono in a Waiting for you row: 12.5.
    val WaitRowMono = 12.5.sp
}
