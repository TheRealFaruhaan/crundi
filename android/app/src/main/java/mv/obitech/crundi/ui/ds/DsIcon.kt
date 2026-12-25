package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.icons.IconPaths
import mv.obitech.crundi.ui.theme.DsDimens

/**
 * The one icon set (ICON_PATHS, as IconPaths.kt) at the design system's
 * stroke: 1.5 on the 24 grid, round ends and joins, no fill. CrundiIcon keeps
 * drawing the same shapes at stroke 2 for screens that are not restyled yet.
 */
internal object DsIcons {
    private val cache = HashMap<String, ImageVector>()

    /** The icon by its ICON_PATHS name, or null if there is none. */
    fun get(name: String): ImageVector? = synchronized(cache) {
        cache[name] ?: IconPaths.all[name]?.let { build(name, it) }?.also { cache[name] = it }
    }

    private fun build(name: String, paths: List<String>): ImageVector {
        val b = ImageVector.Builder(name = "ds-$name", defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
        for (d in paths) {
            b.addPath(
                pathData = PathParser().parsePathString(d).toNodes(),
                fill = null,
                stroke = SolidColor(Color.White),
                strokeLineWidth = DsDimens.IconStroke,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            )
        }
        return b.build()
    }
}

/**
 * One icon of the design system. 16 by default; 14 in buttons and icon
 * buttons, 15 in tabs, 13 in rows, 18 in sheet rows (DsDimens). It takes the
 * colour of the text around it unless `tint` says otherwise. An unknown name
 * draws nothing.
 */
@Composable
fun DsIcon(
    name: String,
    modifier: Modifier = Modifier,
    size: Dp = DsDimens.Icon,
    tint: Color = LocalContentColor.current,
    contentDescription: String? = null,
) {
    val v = DsIcons.get(name) ?: return
    Icon(imageVector = v, contentDescription = contentDescription, modifier = modifier.size(size), tint = tint)
}
