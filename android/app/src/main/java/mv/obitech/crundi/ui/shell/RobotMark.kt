package mv.obitech.crundi.ui.shell

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.Dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/**
 * The Crundi head (headSvg in src/brand.js), drawn natively: 96 by 96, the indigo gradient head with its eyes cut out,
 * the amber antenna and tip. It never moves (redesign phase 2, section 5: nothing drawn while idle).
 */
@Composable
fun RobotHead(modifier: Modifier = Modifier, size: Dp = DsDimens.IconXl) = Canvas(modifier.size(size).graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }) { drawHead() }

private fun DrawScope.drawHead() {
    val u = size.minDimension / 96f
    fun p(x: Float, y: Float) = Offset(x * u, y * u)
    // Antenna and tip.
    drawLine(DsColors.BrandWarm, p(48f, 27f), p(48f, 17f), strokeWidth = 5.5f * u, cap = StrokeCap.Round)
    drawCircle(DsColors.BrandWarm, 6.5f * u, p(48f, 13f))
    // The head, indigo light to deep along the diagonal.
    drawRoundRect(
        Brush.linearGradient(listOf(DsColors.Brand1, DsColors.Brand2), p(14f, 14f), p(82f, 82f)),
        topLeft = p(11f, 26f), size = Size(74f * u, 57f * u), cornerRadius = CornerRadius(23f * u),
    )
    // The eyes are holes (a mask on the web).
    for (x in listOf(32f, 53.5f)) {
        drawRoundRect(
            DsColors.Ink, topLeft = p(x, 43f), size = Size(10.5f * u, 18f * u),
            cornerRadius = CornerRadius(5.2f * u), blendMode = BlendMode.Clear,
        )
    }
}
