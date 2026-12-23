package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import kotlinx.coroutines.delay
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * A screen's own states in the design system: nothing there yet, waiting for the server, and a failure with Retry.
 * Still once drawn (the spinner is the design system's, which stands still in pictures).
 */

/**
 * Nothing here (the web's ds-empty): an optional 20 icon in --t3, the [title] 13 / 500 --t1 (14 on the phone) 8 under
 * it, [body] 12.5 --t2 4 under that, and 16 under them an optional default button (or [actions]: several in a row, 8
 * apart); centred, 320 wide at most.
 */
@Composable
fun DsEmpty(title: String, modifier: Modifier = Modifier, icon: String? = null, body: String? = null, action: String? = null, onAction: (() -> Unit)? = null, fill: Boolean = true, actions: (@Composable RowScope.() -> Unit)? = null) {
    Box((if (fill) modifier.fillMaxSize() else modifier.fillMaxWidth()).padding(DsDimens.S6), contentAlignment = Alignment.Center) {
        Column(Modifier.widthIn(max = DsDimens.EmptyMaxW), horizontalAlignment = Alignment.CenterHorizontally) {
            if (icon != null) DsIcon(icon, size = DsDimens.EmptyIcon, tint = DsColors.T3, modifier = Modifier.padding(bottom = DsDimens.S2))
            Text(title, style = if (dsPhone()) DsType.Label.copy(fontSize = DsPageDimens.SetTextPhone) else DsType.Label, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
            if (body != null) Text(body, style = DsType.Desc, textAlign = TextAlign.Center, modifier = Modifier.padding(top = DsDimens.S1))
            if (action != null && onAction != null) DsButton(action, onAction, modifier = Modifier.padding(top = DsDimens.S4))
            if (actions != null) Row(Modifier.padding(top = DsDimens.S4), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), content = actions)
        }
    }
}

/** Nothing in the list is what was looked for: Nothing matches “foo”. */
@Composable
fun DsNoMatch(query: String, modifier: Modifier = Modifier, fill: Boolean = true) = DsEmpty(dsJumpEmpty(query), modifier, icon = "search", fill = fill)

/**
 * Waiting for the server: the spinner, centred, once the wait is longer than 200 ms (a quick answer shows no
 * spinner). For the first load only: a refresh keeps what is shown.
 */
@Composable
fun DsLoading(modifier: Modifier = Modifier, fill: Boolean = true) {
    val still = LocalInspectionMode.current
    var shown by remember { mutableStateOf(still) }
    LaunchedEffect(Unit) { if (!shown) { delay(LOADING_AFTER_MS); shown = true } }
    Box((if (fill) modifier.fillMaxSize() else modifier.fillMaxWidth()).padding(DsDimens.S6), contentAlignment = Alignment.Center) { if (shown) DsSpinner() }
}

private const val LOADING_AFTER_MS = 200L

/** It did not load: the bad alert line with the words and Retry. */
@Composable
fun DsFailed(text: String, onRetry: (() -> Unit)?, modifier: Modifier = Modifier) {
    DsFailedLine(text, onRetry, modifier)
}

/** A failed load in the one form every tab uses (UAT 7c, part 1 line 15): "Could not load [what]: why". */
fun dsCouldNotLoad(what: String, message: String): String = "Could not load $what: " + message.trim().trimEnd('.')

@Composable
private fun DsFailedLine(text: String, onRetry: (() -> Unit)?, modifier: Modifier) {
    Box(modifier.fillMaxWidth().padding(DsDimens.S3)) {
        DsAlertLine(DsAlertTone.Bad, text, actionLabel = if (onRetry != null) "Retry" else null, onAction = onRetry)
    }
}
