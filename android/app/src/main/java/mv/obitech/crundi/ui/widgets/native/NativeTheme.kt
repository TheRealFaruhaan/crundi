package mv.obitech.crundi.ui.widgets.native

import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.graphics.Color
import mv.obitech.crundi.ui.theme.DsColors

/*
 * The native components' surfaces and tones. Their sizes and type are shared, in ui/ds (DsWidgetDimens,
 * DsWidgetType), number for number with docs/design-system.md and the web's widget-native.css.
 */

/** What a component sits on: the widget's floor (bg2 in a dock, inline card or popover; bg1 in a cell; bg0 in the tab). */
internal val LocalNativeSurface = compositionLocalOf { DsColors.Bg2 }

/** Regular or compact density (rows 32 or 28, gaps 8 and 12 or 4 and 8). */
internal val LocalNativeCompact = compositionLocalOf { false }

/** A tone's colour: text tones (default, muted, meta, ok, warn, bad, info). */
internal fun toneColor(tone: String, default: Color = DsColors.T1): Color = when (tone) {
    "muted" -> DsColors.T2
    "meta" -> DsColors.T3
    "ok" -> DsColors.Ok
    "warn" -> DsColors.Warn
    "bad" -> DsColors.Bad
    "info" -> DsColors.T2
    else -> default
}

/** A tone's -dim fill (a badge's): default and info on --bg3. */
internal fun toneDim(tone: String): Color = when (tone) {
    "ok" -> DsColors.OkDim
    "warn" -> DsColors.WarnDim
    "bad" -> DsColors.BadDim
    else -> DsColors.Bg3
}

/** A token name in a widget (svg, color) as its colour, or null when it is none of them. */
internal fun tokenColor(name: String): Color? = when (name) {
    "t1" -> DsColors.T1; "t2" -> DsColors.T2; "t3" -> DsColors.T3
    "line" -> DsColors.Line; "line-2" -> DsColors.Line2
    "bg0" -> DsColors.Bg0; "bg1" -> DsColors.Bg1; "bg2" -> DsColors.Bg2; "bg3" -> DsColors.Bg3
    "ok" -> DsColors.Ok; "warn" -> DsColors.Warn; "bad" -> DsColors.Bad
    "accent" -> DsColors.Accent
    else -> if (name.startsWith("series-")) name.removePrefix("series-").toIntOrNull()?.let { DsColors.series.getOrNull(it - 1) } else null
}

/** A colour option: a token name or a #rgb / #rrggbb hex. */
internal fun parseColor(v: String): Color? {
    tokenColor(v)?.let { return it }
    val h = v.removePrefix("#")
    if (!v.startsWith("#") || h.any { !it.isLetterOrDigit() }) return null
    val full = when (h.length) { 3 -> h.map { "$it$it" }.joinToString(""); 6 -> h; else -> return null }
    return full.toLongOrNull(16)?.let { Color(0xFF000000 or it) }
}
