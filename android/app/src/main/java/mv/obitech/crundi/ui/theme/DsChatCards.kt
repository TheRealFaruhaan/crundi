package mv.obitech.crundi.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * The cards in a chat's log (build spec 3, 3.2: permission, question, PC
 * job, factory result), the web's chat-log.css values. The card itself is
 * the design system's card (--bg2, --line, radius 12, padding 12); the
 * question card is the design system's own larger one.
 */
object DsChatCards {
    // ─── Every card ───
    /** Between the parts of a card (title, words, block, buttons). */
    val Gap = DsDimens.S2
    /** Between a card's buttons. */
    val ButtonGap = DsDimens.S2
    /** The mono block of a permission's command or input: --bg0, radius 8, at most 12 lines then it scrolls. */
    val PreMaxLines = 12
    val PrePadH = DsDimens.S3
    val PrePadV = DsDimens.S2
    val ShapePre = RoundedCornerShape(DsDimens.RCtl)
    /** Mono 12 / 18 in --t2: a command, an input, a diff line, an output's tail. */
    val Code = DsType.Meta.merge(DsType.Figures).copy(color = DsColors.T2)
    /** A PC job's output: at most 220 high, following its end. */
    val TailMaxH = 220.dp
    /** The factory card's full diff: at most this high, then it scrolls; past [DiffMaxLines] lines "Show all …". */
    val DiffMaxH = 380.dp
    const val DiffMaxLines = 400
    /** The diff's +/− gutter. */
    val DiffGutter = 12.dp
    /** Added and removed lines: --ok / --bad at 8% behind --ok / --bad text. */
    val DiffAddBg = DsColors.Ok.copy(alpha = .08f)
    val DiffDelBg = DsColors.Bad.copy(alpha = .08f)
    /** The state pill of a PC job (as the plan pill): --bg3, radius 6, a status dot then the word. */
    val PillPadH = DsDimens.S2
    val PillPadV = DsDimens.S05
    val PillGap = 6.dp
    /** A card a wait line's press went to: its border is --line-2 for the flash. */
    val FlashBorder = DsColors.Line2

    // ─── The question card (design system › Question card) ───
    val QPad = 20.dp
    val RQ = 16.dp
    val ShapeQ = RoundedCornerShape(RQ)
    /** The question: 20 / 600 (22 on the phone), wrapping freely. */
    val QTitle = DsType.Body.copy(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold)
    val QTitlePhone = QTitle.copy(fontSize = 22.sp, lineHeight = 28.6.sp)
    /** Under the title, before the options. */
    val QTitleGap = DsDimens.S2
    /** "1 of 3" over the title: mono 12 --t3. */
    val QCount = DsType.Meta.merge(DsType.Figures)
    /** An option row: at least 56, the whole row the target, a hairline between rows. */
    val QOptMinH = 56.dp
    val QOptPadV = DsDimens.S2
    /** The picked row: --bg3, radius 8, 8 in at the sides (the row runs 8 out into the card's padding). */
    val QOptPadH = DsDimens.S2
    val ShapeQOpt = RoundedCornerShape(DsDimens.RCtl)
    /** The keycap: 32 square, radius 8, --bg3 (--bg2 on a picked row), mono 14 --t2. */
    val QKey = 32.dp
    val ShapeQKey = RoundedCornerShape(DsDimens.RCtl)
    val QKeyIcon = 14.dp
    val QKeyText = DsType.Body.merge(DsType.Figures).copy(fontSize = 14.sp, lineHeight = 14.sp, fontWeight = FontWeight.Normal, color = DsColors.T2)
    /** Between the keycap and the words. */
    val QKeyGap = DsDimens.S3
    /** The label 16 / 500 over its description 14 --t2. */
    val QLabel = DsType.Body.copy(fontSize = 16.sp, lineHeight = 22.4.sp, fontWeight = FontWeight.Medium)
    val QDesc = DsType.Body.copy(fontSize = 14.sp, lineHeight = 20.3.sp, color = DsColors.T2)
    /** The note under a picked option: in line with its words (keycap 32 + gap 12), 4 above, 12 below. */
    val QNoteStart = QKey + QKeyGap
    val QNoteTop = DsDimens.S1
    val QNoteBottom = DsDimens.S3
    /** "Something else": 16 in --t1, the placeholder --t3. */
    val QElse = DsType.Body.copy(fontSize = 16.sp, lineHeight = 22.4.sp)
    /** The answered line: the question --t2, the answer --t1, the note --t2, " by Cru" --t3. */
    val QAnsweredGap = DsDimens.S2
    /** An answered question's lines, one under the other (the web's cc-qa-list gap). */
    val QAnsweredLineGap = 2.dp
    /** The question card's meta row (Back, "1 of 3", the header word): at least 20 high. */
    val QMetaMinH = 20.dp
}
