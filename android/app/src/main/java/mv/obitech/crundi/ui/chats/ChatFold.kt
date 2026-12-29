package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * Long messages fold (card 14802f66d1d1d1d2, docs/build/next-2.md C): a message sent to Claude (kind "user", whoever
 * wrote it: him, a collaborator, a factory's prompt; an agent's prompt too) of more than [OVER] lines as drawn shows its
 * first [SHOW], the sixth fading out, then "Show more" under the text, inside the bubble. The same numbers and words as
 * the web's (app/vendor/claude-chat.js FOLD_OVER, FOLD_SHOW) and the PC client's. Drawn lines at the bubble's width and
 * the chat's text size, measured once per message, width and size; nothing runs while idle. Opened, it stays open
 * while the chat is open here (the chat's open set, [key]); never saved. The whole text is laid out under the fold,
 * so selecting it all copies every line.
 */
object ChatFold {
    const val OVER = 10
    const val SHOW = 6
    const val MORE = "Show more"
    const val LESS = "Show less"
    /** The entry's mark in the chat's open set (ChatUi.open): opened by the person. */
    fun key(id: String) = "fold:$id"
    fun long(lines: Int) = lines > OVER
}

/** The log keeps a bubble in view after "Show less" (its entry id): set by ChatLog, nothing elsewhere. */
val LocalChatFoldKeep = staticCompositionLocalOf<(String) -> Unit> { {} }

/** How [text] lies at [widthPx]: its drawn lines, the height of the first [ChatFold.SHOW] of them and of the last of those, in px. */
internal data class FoldMeasure(val lines: Int, val showPx: Int, val lastPx: Float)

@Composable
internal fun rememberFoldMeasure(text: AnnotatedString, style: TextStyle, widthPx: Int): FoldMeasure? {
    if (widthPx <= 0) return null
    val measurer = rememberTextMeasurer(cacheSize = 0)
    val density = LocalDensity.current
    val dir = LocalLayoutDirection.current
    return remember(text, style, widthPx, density.density, density.fontScale, dir) {
        val r = measurer.measure(text, style, constraints = Constraints(maxWidth = widthPx), density = density, layoutDirection = dir)
        if (r.lineCount > ChatFold.SHOW) FoldMeasure(r.lineCount, kotlin.math.ceil(r.getLineBottom(ChatFold.SHOW - 1)).toInt(), r.getLineBottom(ChatFold.SHOW - 1) - r.getLineTop(ChatFold.SHOW - 1)) else FoldMeasure(r.lineCount, 0, 0f)
    }
}

/** The folded text's box: [show] high (a line's end), its last line ([fadePx]) fading out. */
internal fun Modifier.foldedTo(show: Dp, fadePx: Float): Modifier = this
    .heightIn(max = show)
    .clipToBounds()
    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
    .drawWithContent {
        drawContent()
        val h = size.height
        if (h <= 0f) return@drawWithContent
        val from = ((h - fadePx) / h).coerceIn(0f, 1f)
        drawRect(Brush.verticalGradient(0f to DsColors.Ink, from to DsColors.Ink, 1f to Color.Transparent), blendMode = BlendMode.DstIn)
    }

/** The control under the text: a quiet text button with a chevron, 44 high to a finger, that says whether it is open. */
@Composable
fun ChatFoldButton(open: Boolean, onToggle: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier
            .heightIn(min = DsDimens.Touch)
            .clickable(role = Role.Button, onClickLabel = if (open) "Fold the message" else "Show the whole message", onClick = onToggle)
            .semantics { stateDescription = if (open) "Expanded" else "Collapsed"; if (open) collapse { onToggle(); true } else expand { onToggle(); true } }
            .padding(end = DsDimens.S1),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
    ) {
        DsIcon("chevron-down", Modifier.rotate(if (open) 180f else 0f), size = DsDimens.IconRow, tint = DsColors.T2)
        Text(if (open) ChatFold.LESS else ChatFold.MORE, style = DsType.Meta.copy(color = DsColors.T2))
    }
}
