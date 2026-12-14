package mv.obitech.crundi.ui.theme

import androidx.compose.foundation.text.selection.LocalTextSelectionColors
import androidx.compose.foundation.text.selection.TextSelectionColors
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.ViewConfiguration
import androidx.compose.ui.unit.DpSize

/**
 * Every role of Material's scheme, from DsColors: none is left at Material's
 * own lavender (DsThemeTest checks each one).
 */
internal val dsScheme = darkColorScheme(
    primary = DsColors.T1,
    onPrimary = DsColors.Bg0,
    primaryContainer = DsColors.Bg3,
    onPrimaryContainer = DsColors.T1,
    inversePrimary = DsColors.Bg2,
    secondary = DsColors.T2,
    onSecondary = DsColors.Bg0,
    secondaryContainer = DsColors.Bg3,
    onSecondaryContainer = DsColors.T1,
    tertiary = DsColors.T2,
    onTertiary = DsColors.Bg0,
    tertiaryContainer = DsColors.Bg3,
    onTertiaryContainer = DsColors.T1,
    background = DsColors.Bg0,
    onBackground = DsColors.T1,
    surface = DsColors.Bg1,
    onSurface = DsColors.T1,
    surfaceVariant = DsColors.Bg2,
    onSurfaceVariant = DsColors.T2,
    surfaceTint = DsColors.T1,
    inverseSurface = DsColors.T1,
    inverseOnSurface = DsColors.Bg0,
    surfaceBright = DsColors.Bg3,
    surfaceDim = DsColors.Bg0,
    surfaceContainerLowest = DsColors.Bg0,
    surfaceContainerLow = DsColors.Bg1,
    surfaceContainer = DsColors.Bg2,
    surfaceContainerHigh = DsColors.Bg2,
    surfaceContainerHighest = DsColors.Bg3,
    outline = DsColors.Line2,
    outlineVariant = DsColors.Line,
    error = DsColors.Bad,
    onError = DsColors.Bg0,
    errorContainer = DsColors.BadDim,
    onErrorContainer = DsColors.Bad,
    scrim = DsColors.Scrim,
)

private val dsTypography = Typography(
    titleLarge = DsType.Label,
    titleMedium = DsType.Label,
    titleSmall = DsType.Label,
    bodyLarge = DsType.Body,
    bodyMedium = DsType.Body,
    bodySmall = DsType.Desc,
    labelLarge = DsType.Label,
    labelMedium = DsType.LabelSm,
    labelSmall = DsType.Meta,
)

/**
 * What a restyled screen wraps itself in: Material 3 set to the design
 * system's colours and type, so the few Material pieces a screen uses match,
 * while the screen itself draws with the Ds* components (package ui.ds) and
 * DsColors / DsType / DsDimens.
 *
 * It sits beside CrundiTheme until phase 7; a screen is in one or the other.
 * It sets text and content colour, never a background: the screen chooses
 * DsColors.Bg0 or Bg1. It also sets the smallest touch area to DsDimens.Touch.
 */
@Composable
fun DsTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = dsScheme, typography = dsTypography) {
        CompositionLocalProvider(
            LocalContentColor provides DsColors.T1,
            LocalTextStyle provides DsType.Body,
            LocalTextSelectionColors provides TextSelectionColors(DsColors.Accent, DsColors.Selection),
        ) {
            DsTouchArea(content)
        }
    }
}

/**
 * Sets the smallest touch area to DsDimens.Touch for `content`. DsTheme does
 * this for a screen. A Popup and a Dialog are windows of their own and take
 * the phone's setting again, so whatever the design system floats (DsMenu,
 * DsBottomSheet) wraps its content in this too.
 */
@Composable
internal fun DsTouchArea(content: @Composable () -> Unit) {
    val view = LocalViewConfiguration.current
    val touch = remember(view) { DsViewConfiguration(view) }
    CompositionLocalProvider(LocalViewConfiguration provides touch, content = content)
}

/**
 * The phone's own touch settings with one change: a control smaller than
 * DsDimens.Touch takes touches in an area that size (Compose's own least is
 * 48). The control is drawn no bigger.
 */
private class DsViewConfiguration(base: ViewConfiguration) : ViewConfiguration by base {
    override val minimumTouchTargetSize: DpSize get() = DpSize(DsDimens.Touch, DsDimens.Touch)
}
