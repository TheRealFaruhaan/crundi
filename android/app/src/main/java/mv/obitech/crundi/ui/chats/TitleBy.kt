package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.AutoTitle
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.icons.CrundiIcon
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * Who gave a chat or a terminal its title (server capability "title-by",
 * src/chat-title.js). A title the person typed is theirs: Claude's automatic
 * titles leave it alone, also after a restart, until the person renames it
 * again or says "Let Claude name it". Every pane the server lists says who
 * named it ([Pane.titleBy]): "person" (marked here with a small pencil),
 * "auto", "unknown" (from a save made before this was recorded: held, not
 * marked) or "" (nobody yet).
 *
 * An older server sends no titleBy, so there is neither mark nor offer; no
 * check of the capability is needed for that.
 */
object TitleBy {
    /** The handshake's name for it (src/client-version.js CAPABILITIES). */
    const val CAPABILITY = "title-by"
    const val MARK = "You named this. Claude will not rename it."
    const val OFFER = "Let Claude name it"
    const val OFFER_DETAIL = "You give this title back, and Claude names it again."

    /** A title the person typed: shown with the mark. */
    fun marked(p: Pane?): Boolean = p?.titleBy == "person"

    /** Held: no automatic title replaces it. */
    fun held(p: Pane?): Boolean = p?.titleBy == "person" || p?.titleBy == "unknown"

    /**
     * "Let Claude name it" is offered for a title that is held, where there
     * is a Claude to name it: not a plain shell, not a pane that is asleep,
     * and not a collaborator's chat (Claude names none of those; the server refuses).
     */
    fun offered(p: Pane?): Boolean = p != null && held(p) && !p.shellOnly && !p.isParked && p.collaborator == null

    /**
     * The title to send for a rename, or null when there is nothing to send:
     * an empty box, or the title as it already reads. Pressing Rename without
     * changing anything is not a rename, and must not turn Claude's title into
     * one Claude may no longer change.
     */
    fun toSend(shown: String, typed: String): String? = typed.trim().take(80).takeIf { it.isNotEmpty() && it != shown.trim() }

    /** What to tell the person after "Let Claude name it". [chat]: a chat; else a Claude terminal. */
    fun words(a: AutoTitle, chat: Boolean): String = when {
        a.at == "now" -> "Claude named it: " + a.long.ifEmpty { a.title }
        chat -> "Claude will name it when its next turn ends"
        else -> "Claude will name it when Claude Code next shows a title"
    }
}

/** The small pencil after a title the person typed. */
@Composable
fun TitleMark(modifier: Modifier = Modifier, size: Dp = MarkSize) {
    CrundiIcon("pencil", modifier.semantics { contentDescription = TitleBy.MARK }, size = size, tint = DsColors.T3)
}

/** "Let Claude name it", under the box of a rename dialog. */
@Composable
fun LetClaudeName(onClick: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        DsButton(TitleBy.OFFER, onClick, icon = "zap")
        Text(TitleBy.OFFER_DETAIL, style = DsType.Desc)
    }
}

// ─── Its own sizes ───

private val MarkSize = 11.dp
