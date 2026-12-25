package mv.obitech.crundi.ui.theme

import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * How Claude's words read where they are drawn as Markdown: the running text, a heading's size (at 1.4, 600), the
 * quote's rule and the room between two blocks. The chat is the web's .cc-assistant, a page (the Inbox, a run) its
 * .ds-md, Cru's its .crv-md. What they share is here once: a list 20 in with 2 between its items, a table at 12.5
 * with cells padded 4 and 8 on a --line grid, code at 12 on its fill.
 */
class DsTextLook(val body: TextStyle, val head: TextUnit, val quote: Dp = DsDimens.Hairline, val gap: Dp = DsDimens.S2) {
    companion object {
        private val Chat = DsTextLook(DsChatLog.Body, 14.sp)
        private val ChatPhone = DsTextLook(DsChatLog.BodyPhone, 16.sp)
        private val Page = DsTextLook(DsType.Control.copy(lineHeight = 20.15.sp), 14.sp)
        private val PagePhone = DsTextLook(DsType.Body, 14.sp)
        /** Cru's written detail in his conversation, 15 / 1.5, and in the voice view's box, 13 / 1.5. */
        val Cru = DsTextLook(DsType.Control.copy(fontSize = 15.sp, lineHeight = 22.5.sp), 16.sp, gap = 6.dp)
        val CruBox = DsTextLook(DsType.Control, 14.sp, gap = 6.dp)

        fun chat(phone: Boolean) = if (phone) ChatPhone else Chat
        fun page(phone: Boolean) = if (phone) PagePhone else Page

        val ListIn = DsDimens.S5
        val ListMarkEnd = 6.dp
        val ListGap = DsDimens.S05
        val HeadTop = DsDimens.S3
        val HeadBottom = DsDimens.S1
        const val HEAD_LINE = 1.4f
        val Table = 12.5.sp
        val CellPadH = DsDimens.S2
        val CellPadV = DsDimens.S1
        /** A column is as wide as its widest cell up to this, then its words wrap. */
        val ColMax = 260.dp
    }
}
