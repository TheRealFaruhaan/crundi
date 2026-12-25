package mv.obitech.crundi.ui.theme

import androidx.compose.runtime.Composable

/**
 * What an activity puts round everything it shows: the design system's theme, [DsTheme] (Material's scheme, type
 * and text selection from DsColors and DsType, and the least touch area). There is no other theme in the app.
 */
@Composable
fun CrundiTheme(content: @Composable () -> Unit) = DsTheme(content)
