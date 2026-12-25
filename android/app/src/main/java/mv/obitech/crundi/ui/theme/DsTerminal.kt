package mv.obitech.crundi.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * A terminal's own colours: the web's xterm theme (TERM_THEME in src/webapp-html.js), one for one. Only terminals use
 * these, everything else DsColors. The ground is --bg0; the rest are the web's xterm values.
 */
object DsTerminal {
    val Background = DsColors.Bg0
    val Foreground = Color(0xFFE8E8F0)
    val Cursor = Color(0xFF6366F1)
    val Selection = Color(0x4D6366F1)

    /** black, red, green, yellow, blue, magenta, cyan, white; then the bright ones. */
    val ansi = listOf(
        Color(0xFF1A1A28), Color(0xFFEF4444), Color(0xFF10B981), Color(0xFFF59E0B),
        Color(0xFF6366F1), Color(0xFFA855F7), Color(0xFF06B6D4), Color(0xFFE8E8F0),
        Color(0xFF5A5A78), Color(0xFFF87171), Color(0xFF34D399), Color(0xFFFBBF24),
        Color(0xFF818CF8), Color(0xFFC084FC), Color(0xFF22D3EE), Color(0xFFFFFFFF),
    )
}
