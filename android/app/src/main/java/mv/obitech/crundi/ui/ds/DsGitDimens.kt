package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The sizes and colours of the Git pieces (build spec 7b, 1.1 and 3.4): the diff view (DsDiff), the question
 * (DsAsk) and the graph's lanes (GitGraphLanes, whose geometry is scripts/fixtures/git/geometry.json). The diff's look is the system's (docs/design-
 * system.md, Chat: diffs on --bg0, Geist Mono 12, added on --ok 8%, removed on --bad 8%). A size one of them uses
 * is here, so a design answer changes one line.
 */
object DsGitDimens {
    // ─── The diff ───
    val DiffBg = DsColors.Bg0
    val DiffAdd = DsColors.Ok.copy(alpha = .08f)
    val DiffDel = DsColors.Bad.copy(alpha = .08f)
    /** A changed part of a line (w): the same colour, stronger. */
    val DiffAddWord = DsColors.Ok.copy(alpha = .24f)
    val DiffDelWord = DsColors.Bad.copy(alpha = .24f)
    /** The +/− sign and the figures in the head. */
    val DiffAddSign = DsColors.Ok
    val DiffDelSign = DsColors.Bad
    /** A chosen line: a 2-wide bar at its start in --accent and its numbers on --accent at 24% (F102). */
    val DiffPickBar = DsColors.Accent
    val DiffPickGutter = DsColors.Accent.copy(alpha = .24f)
    val DiffPickBarW = 2.dp
    /** A change's head (the @@ line): --bg0 between hairlines, 32 high (40 on the phone and in a compact box, F102). */
    val DiffHeadBg = DsColors.Bg0
    val DiffHeadH = DsDimens.HCtl
    val DiffHeadHPhone = DsDimens.HField
    /** Mono 12: a line's text and numbers, a row of 20 (22 on the phone and in a compact box, F102). */
    val DiffText: TextStyle = DsType.Meta.copy(fontFamily = DsType.Mono, fontSize = 12.sp, lineHeight = 20.sp, color = DsColors.T1).merge(DsType.Figures)
    val DiffNum: TextStyle = DiffText.copy(color = DsColors.T3)
    val DiffLineHCompact = 22.sp
    /** git's "No newline at end of file": Geist 12 in --t3, on the code's indent. */
    val DiffNote: TextStyle = DsType.Meta.copy(color = DsColors.T3)
    /** Each number column holds at least this many figures, padded 8 at its end. */
    const val DiffNumMinDigits = 3
    val DiffNumPad = DsDimens.S2
    val DiffSignW = 16.dp
    val DiffTextPadEnd = DsDimens.S4
    /** Until the person chooses, side by side from this width of the diff's own box. */
    val DiffSplitMin = 900.dp
    /** The Unified / Side by side switch shows from this width; under it the diff is compact (one number column, lines wrapped). */
    val DiffSwitchMin = 641.dp
    /** A compact diff's one number column (the mockup's phone: 32). */
    val DiffNumCompact = 32.dp
    /** The empty half of a side-by-side row. */
    val DiffNone = DsColors.Bg1
    /** A tab is drawn as this many spaces (the changed parts' offsets move with it). */
    const val DiffTab = 4
    val DiffShape = RoundedCornerShape(10.dp)

    // ─── The Git tab's controls (mockups/git-redesign.html) ───
    /** A pick button on the phone (the branch, the repository): 36, between the control's 32 and a field's 40. */
    val PickHPhone = 36.dp
    /** The head's bar: 48, on the phone and in a panel too (the web's and the mockup's, F101). */
    val HeadH = DsDimens.HRow
    val HeadHPhone = DsDimens.HRow
    /** A changed file's row: one line of 28 wide and in a panel, two lines of 48 on the phone. */
    val FileH = DsDimens.HSm
    val FileHPhone = DsDimens.HRow
    /** The status letter's column. */
    val LetterW = 16.dp
    val Letter: TextStyle = DsType.Meta.copy(fontFamily = DsType.Mono, fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold, color = DsColors.T2).merge(DsType.Figures)
    /** The wide form's list beside a diff: this share of the tab, within these. */
    const val ListShare = .36f
    val ListMin = 320.dp
    val ListMax = 480.dp
    /** The graph beside a commit's details. */
    const val GraphShare = .44f
    val GraphMin = 420.dp
    val GraphMax = 640.dp
    /** A row chosen in a list whose detail shows beside it (the web's is-sel): --bg2 and a 2-wide --accent bar, 6 in from its top and bottom. */
    val ChosenEdge = DsColors.Accent
    val ChosenEdgeW = 2.dp
    val ChosenEdgeInset = 6.dp
    /** A repository's row in the wide list (the web's gt-rh): 40 high; its branch 150 wide at most. */
    val RepoRowH = DsDimens.HField
    val RepoBranchMax = 150.dp
    /** A blame block's column (the web's gt-bl): 420 wide, the author 48 of it; 104 on the phone (author and age). */
    val BlameW = 420.dp
    val BlameWPhone = 104.dp
    val BlameAuthorW = 48.dp
    /** A wide page's bar (the web's gt-sub): 40 high. */
    val SubBarH = DsDimens.HField
    /** Compare's two ref pickers when wide (the web's gt-cmp field): 220 each. */
    val ComparePickW = 220.dp
    /** A blame's line numbers when wide (the web's gt-l--bl: 52). */
    val BlameNumW = 52.dp
    /** A remote's row in Remotes (the web's gt-rem): 72 high at least. */
    val RemoteRowH = 72.dp
    /** A commit list's row (compare, history: the web's gt-cl__r): 44 high at least. */
    val CommitRowH = DsDimens.Touch
    /** The wide form from this width of the tab's own box; under it, a panel's form (one screen at a time). */
    val WideMin = 900.dp
    /** A conflict's sides: the series' first two colours at 9%, as the mockup. */
    val SideA = DsColors.series[0].copy(alpha = .09f)
    val SideB = DsColors.series[1].copy(alpha = .09f)
    /** A side's square before its label: 8, radius 2, in the side's colour. */
    val SideMark = 8.dp
    val SideMarkShape = RoundedCornerShape(2.dp)
    /** A ref mark in the graph and a commit's details: mono 11 / 500, padding 1 5, radius 4, an 11 icon 4 before. */
    val RefIcon = 11.dp
    val RefPadH = 5.dp
    val RefPadV = 1.dp
    val RefGap = DsDimens.S1
    /** The head's branch button and repository picker: the widest they go before the name is cut. */
    val BranchMax = 200.dp
    val RepoMax = 160.dp
    /** The view switch in the wide head. */
    val ViewSwitchW = 200.dp
    /** The widest a mark goes before its name is cut. */
    val RefMax = 160.dp
    /** A graph row's time and author columns, wide. */
    val GraphAuthorW = 88.dp
    val GraphTimeW = 72.dp
    val GraphHashW = 64.dp
    /** The graph's search field keeps this much (F113); under [GraphToolsRoomy] the bar's others fold first. */
    val GraphSearchMin = 200.dp
    /** Upstream…'s list of remote branches: it scrolls past this. */
    val UpstreamListMax = 320.dp
    val GraphToolsRoomy = 560.dp

    // ─── The question ───
    /** Lists under the body: eight shown, then "and 12 more". */
    const val AskListMax = 8
    val AskRowMono: TextStyle = DsType.Meta.copy(fontFamily = DsType.Mono, color = DsColors.T3).merge(DsType.Figures)

    // ─── The graph (the colours are the series palette's: O5, its second place) ───
    /** Lane n's colour: the series palette in its order; the server keeps neighbours apart (2.5). */
    fun lane(color: Int): Color = DsColors.series[Math.floorMod(color, DsColors.series.size)]
    /** Lanes past the most drawn share the last column at this alpha. */
    const val LaneFaded = .4f
}
