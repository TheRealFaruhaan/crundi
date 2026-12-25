package mv.obitech.crundi.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * The chat's transcript (build spec 3, 3.1: Patterns › Chat panel, Messages),
 * its sizes, colours and words in one place, as src/design-system/chat-log.css
 * and the layout preview's dsp- drawings of the chat (src/style-layout.js)
 * have them. Built on DsDimens, DsColors and DsType: only what the transcript
 * alone needs is here.
 */
object DsChatLog {
    // ─── The log ───

    /** The log's padding (chat body padding) and the room between two entries. */
    val Pad = DsDimens.S4
    val Gap = DsDimens.S3
    /** Room under the last entry, for the floating dock and Go to the newest. */
    val PadBottom = 48.dp
    /** Within this of its end, the log counts as at its end when room grows there (the web's 2 px). */
    val EndSlack = 2.dp
    /** In full screen the log is centred in this width. */
    val MaxW = 820.dp

    /** Running text, 13 / 1.5; the phone's 15 / 1.6. Scaled by the chat's text size (the density's font scale). */
    val Body = DsType.Control.copy(fontSize = 13.sp, lineHeight = 19.5.sp)
    val BodyPhone = DsType.Control.copy(fontSize = 15.sp, lineHeight = 24.sp)

    // ─── Day markers (D17) ───

    /** Mono 11 / 500 in --t3, centred, 12 above and below. */
    val Day = DsType.MonoSmall.copy(lineHeight = 16.sp)

    // ─── Yours ───

    /** --bg3, a --line edge, radius 12 12 4 12, padding 8 12, at most 85% of the log. */
    val Mine = RoundedCornerShape(topStart = 12.dp, topEnd = 12.dp, bottomEnd = 4.dp, bottomStart = 12.dp)
    val MinePadH = DsDimens.S3
    val MinePadV = DsDimens.S2
    const val MineMaxShare = 0.85f

    // ─── Thinking and tool rows ───

    /** A tool row, a thinking row and a group's row: 28 high. */
    val RowH = 28.dp
    /** A thinking's rule: 1 px --line, 6 in from the log's edge; its words start 12 after it. Tool details start 12 in. */
    val RuleInset = 6.dp
    val RowPadStart = DsDimens.S3
    /** A tool row's press and running fill reach this far past the text's edges (the web's cc-trow: margin -8, padding 8). */
    val RowBleed = DsDimens.S2
    /** A running row's fill (--bg2) and its press: radius 8 (--r-ctl). */
    val RowShape = DsDimens.ShapeCtl
    /** The verb 13 / 500 --t1; the argument and the result mono 12. */
    val Verb = DsType.Label
    val Arg = DsType.Meta.copy(color = DsColors.T2).merge(DsType.Figures)
    val Result = DsType.Meta.merge(DsType.Figures)
    /** Thinking's word: 13 in --t2; its text 12.5 --t2 by a 1 px --line rule. */
    val Think = DsType.Control.copy(color = DsColors.T2)
    val ThinkText = DsType.Desc
    /** A row's opened detail: --bg2, radius 8, input and result in mono 12. */
    val Detail = DsType.Meta.copy(color = DsColors.T2).merge(DsType.Figures)
    /** The detail's most before it scrolls. */
    val DetailMaxH = 340.dp
    /** A result is cut at this many characters (as today on every client). */
    const val RESULT_CUT = 6000

    // ─── Diffs (D22) ───

    val DiffShape = RoundedCornerShape(10.dp)
    val DiffPadH = 10.dp
    val DiffHeadPadV = 6.dp
    val DiffLinePadV = 1.dp
    /** The gutter that carries + and −. */
    val DiffGutter = DsDimens.S3
    val DiffText = DsType.Meta.copy(color = DsColors.T2, lineHeight = 18.sp).merge(DsType.Figures)
    /** An added or removed line's fill: --ok or --bad at 8%. */
    val DiffAdd = DsColors.Ok.copy(alpha = 0.08f)
    val DiffDel = DsColors.Bad.copy(alpha = 0.08f)

    // ─── Rows of the turn ───

    /** The result line: mono 12 --t3, centred, over a --line hairline. */
    val TurnResult = DsType.Meta.merge(DsType.Figures)
    /** A notice: 12.5 --t3, centred. */
    val Notice = DsType.Desc.copy(color = DsColors.T3)
    /** An error row: --bad on --bad-dim, radius 8, padding 8 12. */
    val ErrorText = DsType.Desc.copy(color = DsColors.Bad)
    val BoxPadH = DsDimens.S3
    val BoxPadV = DsDimens.S2
    /** "Goal not yet met": its head 12 / 500 in --warn. */
    val GoalHead = DsType.LabelSm.copy(color = DsColors.Warn)

    // ─── Cards above the composer ───

    /** A ds-card: --bg2, a --line edge, radius 12, padding 12. */
    val CardPad = DsDimens.S3
    /** The recap's text scrolls past this. */
    val RecapMaxH = 120.dp
    /** The suggestion chip: radius 8 (--r-ctl). */
    val SugShape = DsDimens.ShapeCtl
    // A code block in the chat (the web's .cc-assistant pre): no header and no edge, on the chat's code fill,
    // radius 8, padding 8 12, mono 12 / 1.5; its copy button (the web's cc-copyhint, 24, --bg2, a --line-2
    // hairline) at the top right, 6 in (issue 14).
    val CodeShape = DsDimens.ShapeCtl
    val CodePadV = DsDimens.S2
    val CodePadH = DsDimens.S3
    val CodeText = TextStyle(fontFamily = DsType.Mono, fontSize = 12.sp, lineHeight = 18.sp, color = DsColors.T1)
    val CodeCopyInset = 6.dp
    /** Room at the chip's end for its x (the web's .cc-sug padding-right 32). */
    val SugPadEnd = 32.dp

    // ─── Go to the newest ───

    /** A 32 round button, 12 in from the log's bottom right, with a 6 --accent dot. */
    val Jump = DsDimens.S8
    val JumpInset = DsDimens.S3
    val JumpIcon = DsDimens.Icon
    val JumpDot = 6.dp
    /** How many times its nudge runs, then it is still (D18), and one nudge's length. */
    const val JUMP_NUDGES = 3
    const val JUMP_NUDGE_MS = 1600

    // ─── Media ───

    /** A picture's or player's frame: radius 8. */
    val MediaShape = DsDimens.ShapeCtl

    /** Medium weight, for the few words that need it. */
    val Medium = FontWeight.Medium

    /** A plain text style of the log in [phone] size or the panel's. */
    fun body(phone: Boolean): TextStyle = if (phone) BodyPhone else Body
}
