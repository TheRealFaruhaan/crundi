package mv.obitech.crundi.voice

import mv.obitech.crundi.ui.theme.DsTextLook
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import mv.obitech.crundi.ui.components.MarkdownText
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * Cru's folded row (the web's .crv-wk__h): a chevron (13, --t3; a spinner while [live]), the [label] in
 * LabelSm --t2 and the [count] in mono --t3, then [trailing]. One shared row for a turn's Workings and a
 * reply's written Details, so both read and open the same way. [onToggle] null: nothing to open. As wide as
 * [modifier] makes it (the Workings row fills its line; the voice view's Details row sits centred).
 */
@Composable
internal fun CruFoldRow(
    label: String,
    count: String,
    open: Boolean,
    onToggle: (() -> Unit)?,
    modifier: Modifier = Modifier,
    live: Boolean = false,
    what: String = label.lowercase(),
    trailing: @Composable RowScope.() -> Unit = {},
) {
    Row(
        modifier.heightIn(min = DsDimens.HSm)
            .clickable(enabled = onToggle != null, role = Role.Button, onClickLabel = if (open) "Fold the $what" else "Show the $what") { onToggle?.invoke() }
            .semantics { stateDescription = if (open) "Open" else "Folded" }
            .padding(horizontal = DsDimens.S1),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        if (live) DsSpinner(Modifier.size(DsDimens.IconRow)) else DsIcon(if (open) "chevron-down" else "chevron-right", size = DsDimens.IconRow, tint = DsColors.T3)
        Text(label, style = DsType.LabelSm.copy(color = DsColors.T2))
        if (count.isNotEmpty()) Text(count, style = DsType.Meta.merge(DsType.Figures))
        trailing()
    }
}

/**
 * The written detail under Cru's spoken reply (18 Dec, the owner: it can be very long): with words said, one
 * folded "Details" row with its size ([CruDetail.count]), opened in place by a tap; with nothing said, shown
 * open. [card]: the voice view's card on --bg2 (the web's .crv-detail__b); the chat view draws it as text.
 */
@Composable
internal fun CruDetails(speak: String, detail: String, opened: Boolean, onToggle: () -> Unit, modifier: Modifier = Modifier, card: Boolean = false) {
    if (detail.isEmpty()) return
    val open = CruDetail.open(speak, opened)
    // The voice view (card): the row centred under the centred reply, as the web's .crv-detail; the chat view: at the reply's left.
    Column(modifier.fillMaxWidth(), horizontalAlignment = if (card) Alignment.CenterHorizontally else Alignment.Start, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        if (speak.isNotBlank()) CruFoldRow("Details", CruDetail.count(detail), open, onToggle)
        if (open) {
            // The voice view's box: at most DETAIL_MAX high, scrolling on its own, its foot fading out over 16 (as the
            // words area's), so a long detail never runs under the hint or the bar.
            if (card) Box(Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard)) {
                Box(
                    Modifier.fillMaxWidth().heightIn(max = DETAIL_MAX)
                        .verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S3, vertical = DsDimens.S25),
                ) { MarkdownText(detail, look = DsTextLook.CruBox) }
            }
            else MarkdownText(detail, look = DsTextLook.Cru)
        }
    }
}

/** The voice view's detail box at its tallest: past it, the box scrolls on its own. */
private val DETAIL_MAX = 240.dp
