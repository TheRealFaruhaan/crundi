package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/** The desktop's words for a chat's state (the composer's status line). */
fun AgentState.words(): String = when (this) {
    AgentState.NeedsInput -> "needs you"
    AgentState.Working -> "working"
    AgentState.Waiting -> "waiting"
    AgentState.Idle -> "idle"
    AgentState.Exited -> "ended"
}

/** "claude-opus-5-5" -> "opus 5.5"; "sonnet" stays. */
fun shortModel(model: String): String {
    if (model.isBlank()) return ""
    val m = Regex("^claude-([a-z]+)-(\\d+)(?:-(\\d+))?").find(model) ?: return model
    val ver = m.groupValues[2] + (m.groupValues[3].takeIf { it.isNotEmpty() && it.length <= 2 }?.let { ".$it" } ?: "")
    return m.groupValues[1] + " " + ver
}

/** "3m ago", "2h ago", "yesterday", from epoch ms. */
fun ago(ms: Long, now: Long = System.currentTimeMillis()): String {
    if (ms <= 0) return ""
    return mv.obitech.crundi.ui.ds.DsAgo.CHAT.words(ms, now)
}

fun bytes(n: Long): String = when {
    n < 1024 -> "$n B"
    n < 1024 * 1024 -> "%.0f KB".format(n / 1024.0)
    n < 1024L * 1024 * 1024 -> "%.1f MB".format(n / 1024.0 / 1024)
    else -> "%.1f GB".format(n / 1024.0 / 1024 / 1024)
}

fun tokens(n: Long): String = if (n >= 1000) "%.1fk".format(n / 1000.0) else n.toString()

/**
 * The chat's little spinner: the design system's (DsSpinner) at [size]. It
 * turns only while it is drawn, which is only while what it waits on lasts,
 * and is still under reduced motion and in pictures.
 */
@Composable
fun Spinner(size: Dp = DsDimens.TickIcon) {
    mv.obitech.crundi.ui.ds.DsSpinner(Modifier.size(size))
}

/** A small modal's card (the menu's surface: --bg2, --line-2, radius 12): its title with a close x, then content. */
@Composable
fun SheetCard(title: String, onDismiss: () -> Unit, modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) {
    DsTheme {
        Column(
            modifier.widthIn(max = SheetCardMaxW).fillMaxWidth()
                .background(DsColors.Bg2, DsDimens.ShapeCard)
                .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard)
                .padding(DsDimens.S1),
        ) {
            Row(Modifier.fillMaxWidth().padding(start = DsDimens.S2), verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = DsType.Label, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                DsIconButton("x", "Close", onDismiss)
            }
            content()
        }
    }
}

/** The small modal's widest. */
private val SheetCardMaxW = 440.dp
