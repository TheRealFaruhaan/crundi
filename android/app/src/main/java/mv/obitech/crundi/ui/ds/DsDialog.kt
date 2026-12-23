package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * A dialog in the middle of the screen (build spec 4, 3.4: the resume
 * chooser): the popover's surface (ds-pop: --bg2, --line-2, radius 12, the
 * floating shadow), 560 wide and never wider than the screen less 32, at
 * most 70% of its height, the title and description at its head and an x
 * that closes it. On a phone it is a DsBottomSheet with the same parts.
 * Back, Esc, the x, a touch outside (the sheet's scrim and drag) close it.
 */

/** The dialog's width (shl-cr in shell.css). */
val DsDialogW = 560.dp
/** Kept from the screen's edges. */
private val DialogMargin = 16.dp
/** At most this share of the screen's height. */
private const val DIALOG_MAX_H = 0.7f

@Composable
fun DsDialog(
    onDismiss: () -> Unit,
    title: String,
    modifier: Modifier = Modifier,
    description: String? = null,
    phone: Boolean = dsPhone(),
    /** The x at the head; false where Cancel is there to close it (the Delete dialog, as the web's). */
    closeButton: Boolean = true,
    content: @Composable ColumnScope.() -> Unit,
) {
    if (phone) {
        DsBottomSheet(onDismiss = onDismiss, modifier = modifier, title = title, description = description, form = true, dialog = true, content = content)
        return
    }
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        DsTheme { DsDialogPanel(title, onDismiss, modifier, description, closeButton, content) }
    }
}

/** The dialog's panel where it stands (also what pictures draw). */
@Composable
fun DsDialogPanel(
    title: String,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    description: String? = null,
    closeButton: Boolean = true,
    content: @Composable ColumnScope.() -> Unit,
) {
    val cfg = LocalConfiguration.current
    val wide = (cfg.screenWidthDp.dp - DialogMargin * 2).coerceAtMost(DsDialogW)
    Column(
        modifier
            .dsFloatShadow(DsDimens.RPop)
            .width(wide)
            .heightIn(max = cfg.screenHeightDp.dp * DIALOG_MAX_H)
            .background(DsColors.Bg2, DsDimens.ShapePop)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapePop)
            .padding(DsDimens.Hairline + DsDimens.PopPad)
            .semantics { paneTitle = title },
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                title, style = DsType.Label,
                modifier = Modifier.weight(1f).padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.MenuPad, bottom = DsDimens.S05)).semantics { heading() },
            )
            if (closeButton) DsIconButton("x", "Close", onDismiss)
        }
        if (description != null) Text(description, style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S2)))
        Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()), content = content)
    }
}
