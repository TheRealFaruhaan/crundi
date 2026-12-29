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
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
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
 * most the window's height less 24, the title and description at its head and
 * an x that closes it. The title and the foot (DsDialogFoot: Cancel and the
 * button) stay where they are and only the body between them scrolls, as the
 * web's .ds-dlg__body does (F38). On a phone it is a DsBottomSheet with the
 * same parts. Back, Esc, the x, a touch outside (the sheet's scrim and drag)
 * close it.
 */

/** The dialog's width (shl-cr in shell.css). */
val DsDialogW = 560.dp
/** Kept from the screen's edges. */
private val DialogMargin = 16.dp
/** What it keeps from the window's height: it may grow to the window less this. */
internal val DialogKeepH = 24.dp

/**
 * Where a wide dialog's foot goes. The panel gives one to its body; a [DsDialogFoot] in the body hands its buttons to
 * it, and the panel draws them under the scrolling body, so they are never scrolled out of sight. A sheet gives none:
 * its foot stays at the end of its body.
 */
@Stable
class DsDialogFootHost internal constructor() {
    internal var foot by mutableStateOf<(@Composable () -> Unit)?>(null)
}

val LocalDsDialogFoot = staticCompositionLocalOf<DsDialogFootHost?> { null }

/**
 * A dialog's foot (Cancel and its button). In a wide dialog it stands under the body, out of the scroll; anywhere else
 * (a sheet, a picture of the body alone) it stays where it is written.
 */
@Composable
fun DsDialogFoot(content: @Composable () -> Unit) {
    val host = LocalDsDialogFoot.current
    if (host == null) {
        content()
        return
    }
    val latest = rememberUpdatedState(content)
    val foot: @Composable () -> Unit = remember(host) { { latest.value() } }
    // Handed over while composing (F55, F71): the panel composes its foot after the body, in this same pass, so the
    // first frame already has the buttons and the dialog never grows once they come.
    if (host.foot !== foot) host.foot = foot
    DisposableEffect(host) { onDispose { if (host.foot === foot) host.foot = null } }
}

@Composable
fun DsDialog(
    onDismiss: () -> Unit,
    title: String,
    modifier: Modifier = Modifier,
    description: String? = null,
    phone: Boolean = dsPhone(),
    /** The x at the head; false where Cancel is there to close it (the Delete dialog, as the web's). */
    closeButton: Boolean = true,
    /** Something at the title's end, on its line (Mindmap Help's "Show all pictures", the web's dialog head). */
    headAction: (@Composable () -> Unit)? = null,
    /**
     * A form that asks before it closes (ruling 34): its field count and how many changed. Null: it closes as it always
     * has. A form whose state is its own reports it from inside with [DsFormLeave] and cancels with [dsFormCancel].
     */
    leave: DsLeave? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    if (phone) {
        DsBottomSheet(onDismiss = onDismiss, modifier = modifier, title = title, description = description, form = true, dialog = true, headAction = headAction, leave = leave, closeButton = closeButton, content = content)
        return
    }
    val guard = rememberDsLeaveGuard(leave, onDismiss)
    Dialog(onDismissRequest = guard.close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        DsTheme {
            CompositionLocalProvider(LocalDsLeave provides guard) {
                DsDialogPanel(title, guard.close, modifier, description, closeButton, headAction = headAction, content = content)
            }
        }
    }
    DsLeaveQuestion(guard)
}

/** The dialog's panel where it stands (also what pictures draw). */
@Composable
fun DsDialogPanel(
    title: String,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    description: String? = null,
    closeButton: Boolean = true,
    headAction: (@Composable () -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val cfg = LocalConfiguration.current
    val wide = (cfg.screenWidthDp.dp - DialogMargin * 2).coerceAtMost(DsDialogW)
    val host = remember { DsDialogFootHost() }
    Column(
        modifier
            .dsFloatShadow(DsDimens.RPop)
            .width(wide)
            .heightIn(max = (cfg.screenHeightDp.dp - DialogKeepH).coerceAtLeast(DsDimens.HField * 3))
            .background(DsColors.Bg2, DsDimens.ShapePop)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapePop)
            .padding(DsDimens.Hairline + DsDimens.PopPad)
            .semantics { paneTitle = title },
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                title, style = DsType.DialogHead,
                modifier = Modifier.weight(1f).padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.MenuPad, bottom = DsDimens.S05)).semantics { heading() },
            )
            if (headAction != null) headAction()
            if (closeButton) DsIconButton("x", "Close", onDismiss)
        }
        if (description != null) Text(description, style = DsType.Meta.copy(color = DsColors.T2), modifier = Modifier.padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S2)))
        CompositionLocalProvider(LocalDsDialogFoot provides host, LocalDsFormFieldH provides DsPlanningDimens.Field32) {
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()), content = content)
        }
        // The foot, under the body and out of its scroll; inset as the bodies are (S2), so it lines up with them, and 12
        // under the last field with its own 4 (the web's .ds-dlg__foot, F56).
        host.foot?.let { foot -> Column(Modifier.fillMaxWidth().padding(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S2)) { foot() } }
    }
}
