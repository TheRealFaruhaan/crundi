package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/** An alert line's tone: bad on --bad-dim, warn on --warn-dim, info on --bg3 in --t2, done on --bg2 with the icon in --ok (a finished run's line). */
enum class DsAlertTone {
    Bad, Warn, Info, Done;

    companion object {
        /** A widget's tone word ("bad", "warn", anything else info). */
        fun of(word: String?): DsAlertTone = when (word) { "bad" -> Bad; "warn" -> Warn; else -> Info }
    }
}

/**
 * The alert line that stays (the web's ds-alert with a tone, as a widget draws it): radius 8, padding 6 8, the
 * icon 14 (alert-triangle, or info for the info tone, check for done), 12.5 text in --t1 (--t2 for info), an optional small
 * default button ([actionLabel]; "Retry" carries the refresh icon, the web's alertLine, unless [actionIcon] says otherwise; [actionBusy] puts the
 * spinner in the icon's place, the caller giving the -ing word). Not dismissible: the dismissible one above the composer is the other
 * DsAlertLine. A screen reader is told politely.
 */
@Composable
fun DsAlertLine(
    tone: DsAlertTone,
    text: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    icon: String? = null,
    actionBusy: Boolean = false,
    actionIcon: String? = actionLabel?.let(::retryIcon),
) = DsAlertLine(tone, androidx.compose.ui.text.AnnotatedString(text), modifier, actionLabel, onAction, icon, actionBusy, actionIcon)

/** The same line with words in parts (a title in --t1 and its sub in --t2, as a factory's one-line card). [actionEnabled] off greys the button (an answered card). */
@Composable
fun DsAlertLine(
    tone: DsAlertTone,
    text: androidx.compose.ui.text.AnnotatedString,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    icon: String? = null,
    actionBusy: Boolean = false,
    actionIcon: String? = actionLabel?.let(::retryIcon),
    actionEnabled: Boolean = true,
) {
    val fill = when (tone) { DsAlertTone.Bad -> DsColors.BadDim; DsAlertTone.Warn -> DsColors.WarnDim; DsAlertTone.Info -> DsColors.PillFill; DsAlertTone.Done -> DsColors.Bg2 }  // the static --bg3 fill, as a pill's
    val ic = when (tone) { DsAlertTone.Bad -> DsColors.Bad; DsAlertTone.Warn -> DsColors.Warn; DsAlertTone.Info -> DsColors.T2; DsAlertTone.Done -> DsColors.Ok }
    Row(
        modifier.fillMaxWidth().background(fill, DsDimens.ShapeAlert).padding(horizontal = DsDimens.AlertPadH, vertical = DsDimens.AlertPadV)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.AlertGap),
    ) {
        DsIcon(icon ?: when (tone) { DsAlertTone.Info -> "info"; DsAlertTone.Done -> "check"; else -> "alert-triangle" }, size = DsDimens.AlertIcon, tint = ic)
        Text(text, style = DsWidgetType.Alert.copy(color = if (tone == DsAlertTone.Info) DsColors.T2 else DsColors.T1), modifier = Modifier.weight(1f))
        if (actionLabel != null && onAction != null) DsButton(actionLabel, onAction, small = true, icon = actionIcon, busy = actionBusy, enabled = actionEnabled)
    }
}

/** Retry, wherever something failed, is the small default button with the refresh icon (F10's decided form). */
internal fun retryIcon(label: String): String? = if (label == "Retry") "refresh" else null

/** A checked field's error line: alert-triangle 13 and 12 text in --bad; an optional small default button (Retry, with the refresh icon) after it, as the web's save-failed Retry. */
@Composable
fun DsFieldError(text: String, modifier: Modifier = Modifier, actionLabel: String? = null, onAction: (() -> Unit)? = null) {
    // With an action (Retry), the words take the free width and the action sits at the line's end, as the web's (F230).
    val act = actionLabel != null && onAction != null
    Row((if (act) modifier.fillMaxWidth() else modifier).semantics { liveRegion = LiveRegionMode.Polite }, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        DsIcon("alert-triangle", size = DsWidgetDimens.ErrorIcon, tint = DsColors.Bad)
        Text(text, style = DsWidgetType.Error, modifier = Modifier.weight(1f, fill = act))
        if (actionLabel != null && onAction != null) DsButton(actionLabel, onAction, small = true, icon = retryIcon(actionLabel))
    }
}
