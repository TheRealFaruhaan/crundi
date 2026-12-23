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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * A screen's own states in the design system: nothing there yet, waiting for the server, and a failure with Retry.
 * Still once drawn (the spinner is the design system's, which stands still in pictures).
 */

/**
 * Nothing here: an optional 18 icon in --t3, the [title] 13 / 500 --t1, [body] 12.5 --t2, an optional default button
 * (or [actions]: several buttons in a row, 8 apart, the web's gt-empty__a); centred, 320 wide at most.
 */
@Composable
fun DsEmpty(title: String, modifier: Modifier = Modifier, icon: String? = null, body: String? = null, action: String? = null, onAction: (() -> Unit)? = null, fill: Boolean = true, actions: (@Composable RowScope.() -> Unit)? = null) {
    Box((if (fill) modifier.fillMaxSize() else modifier.fillMaxWidth()).padding(DsDimens.S6), contentAlignment = Alignment.Center) {
        Column(Modifier.widthIn(max = DsDimens.EmptyMaxW), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (icon != null) DsIcon(icon, size = DsDimens.IconSheet, tint = DsColors.T3)
            Text(title, style = DsType.Label, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
            if (body != null) Text(body, style = DsType.Desc, textAlign = TextAlign.Center)
            if (action != null && onAction != null) DsButton(action, onAction, modifier = Modifier.padding(top = DsDimens.S1))
            if (actions != null) Row(Modifier.padding(top = DsDimens.S1), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), content = actions)
        }
    }
}

/** Waiting for the server: the spinner, centred. */
@Composable
fun DsLoading(modifier: Modifier = Modifier, fill: Boolean = true) {
    Box((if (fill) modifier.fillMaxSize() else modifier.fillMaxWidth()).padding(DsDimens.S6), contentAlignment = Alignment.Center) { DsSpinner() }
}

/** It did not load: the bad alert line with the words and Retry. */
@Composable
fun DsFailed(text: String, onRetry: (() -> Unit)?, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().padding(DsDimens.S3)) {
        DsAlertLine(DsAlertTone.Bad, text, actionLabel = if (onRetry != null) "Retry" else null, onAction = onRetry)
    }
}
