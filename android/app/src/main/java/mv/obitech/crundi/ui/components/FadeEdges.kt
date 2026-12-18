package mv.obitech.crundi.ui.components

import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * A scrolling area that fades out at its [top] and [bottom] edges (a mask on it, not a layer over it), so what
 * scrolls past reads as scrolled away, never as a bar under what is above it or text running into what is below
 * (18 Dec, the owner, on Cru: the web's mask on .crv-words and .crv-chat, 12 at the field and 16 at the bar).
 * Drawn only when what is under it draws: nothing of its own moves.
 */
fun Modifier.fadeEdges(top: Dp = 12.dp, bottom: Dp = 16.dp): Modifier = this
    .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
    .drawWithContent {
        drawContent()
        val h = size.height
        if (h <= 0f) return@drawWithContent
        val t = (top.toPx() / h).coerceIn(0f, 0.5f)
        val b = (bottom.toPx() / h).coerceIn(0f, 0.5f)
        drawRect(Brush.verticalGradient(0f to Color.Transparent, t to Color.Black, 1f - b to Color.Black, 1f to Color.Transparent), blendMode = BlendMode.DstIn)
    }
