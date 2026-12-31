package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import mv.obitech.crundi.api.model.ChatIcon
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** One chip of the open-panels strip: a panel's title, and its dot for a chat or a terminal. */
@Immutable
data class DsChipData(
    val key: String,
    val title: String,
    val dot: DsPanelState? = null,
    val icon: ChatIcon? = null,
    /** Something small after the title (a widget's "approve" badge while it waits), kept in view as the title shortens. */
    val trailing: (@Composable () -> Unit)? = null,
)

/** What a screen reader hears for the pencil after a title the person named (the header's). */
const val DS_NAMED_MARK = "You named this"

/**
 * A chip (the web's ds-chip): 32 high, padding 0 12, radius 8, the title in
 * 13 --t2 up to 180 wide with an ellipsis, an optional dot first. Selected:
 * --bg3 and --t1. Pressed, or something dragged held over it ([hovered], the
 * web's .is-active): --bg3.
 */
@Composable
fun DsChip(
    title: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    dot: DsPanelState? = null,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
    /** A chat's own icon (3.12), 13 before the title. */
    icon: ChatIcon? = null,
    /** Something dragged is held over it: the pressed look. */
    hovered: Boolean = false,
    /** After the title (a badge), which shortens first so this stays whole. */
    trailing: (@Composable () -> Unit)? = null,
    /** The title in mono 12 (a branch name: the web's .shl-wt-new__chip). */
    mono: Boolean = false,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val fill = dsColor(if (selected || hovered || (pressed && able)) DsColors.Selected else Color.Transparent)
    Row(
        modifier
            .dsFocusRing(focused && able, DsDimens.ShapeChip)
            .heightIn(min = DsDimens.ChipH)
            .widthIn(max = DsDimens.ChipMaxW)
            .background(fill, DsDimens.ShapeChip)
            .selectable(selected = selected, interactionSource = src, indication = null, enabled = able, role = Role.Tab, onClick = dsGuard(able, onClick))
            .padding(horizontal = DsDimens.ChipPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.ChipDotGap),
    ) {
        if (dot != null) DsStatusDot(dot.dot, live = dot.live, label = dot.word)
        DsChatIcon(icon, size = DsDimens.ChatIconSm, tint = if (selected) DsColors.T1 else DsColors.T2)
        Text(
            title, style = (if (mono) DsType.Meta.copy(fontFamily = DsType.Mono) else DsType.Control).copy(color = if (selected) DsColors.T1 else DsColors.T2), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis,
            modifier = if (trailing != null) Modifier.weight(1f, fill = false) else Modifier,
        )
        trailing?.invoke()
    }
}

/**
 * The chip's tools variant (the web's ds-chip--tools): the phone's shown chip when its panel is alone on screen,
 * which carries what the panel's header would. DsChip selected (32 high, radius 8, --bg3, --t1), padding 0 4 0 12,
 * at most 260 wide as a whole, and after the title [tools] (the panel's "…" and Close as 24 row icon buttons, 2
 * apart). [word] ("Needs input", "Waiting") takes the title's place in the title's own style (13 --t1) while the
 * panel waits; a title the person [named] has the header's pencil after it (12, --t3), which goes with the title
 * while the word shows; [since] (ms) draws a working panel's timer after the title (D15). The title part is the tab
 * (a tap shows the panel); a screen reader hears the title, "You named this" and the word.
 */
@Composable
fun DsToolsChip(
    title: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    dot: DsPanelState? = null,
    icon: ChatIcon? = null,
    word: String? = null,
    named: Boolean = false,
    since: Long = 0,
    tools: @Composable RowScope.() -> Unit,
) {
    val src = dsSource(null)
    val focused by src.collectIsFocusedAsState()
    Row(
        modifier
            .heightIn(min = DsDimens.ChipH)
            .widthIn(max = DsDimens.ChipToolsMaxW)
            .background(DsColors.Selected, DsDimens.ShapeChip)
            .padding(end = DsDimens.ChipToolsPadEnd),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.ChipDotGap),
    ) {
        Row(
            Modifier
                .weight(1f, fill = false)
                .dsFocusRing(focused, DsDimens.ShapeChip)
                .heightIn(min = DsDimens.ChipH)
                .selectable(selected = true, interactionSource = src, indication = null, role = Role.Tab, onClick = onClick)
                .semantics(mergeDescendants = true) { contentDescription = if (word != null) listOfNotNull(title, DS_NAMED_MARK.takeIf { named }, word).joinToString(", ") else title }
                .padding(start = DsDimens.ChipPadH),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.ChipDotGap),
        ) {
            if (dot != null) DsStatusDot(dot.dot, live = dot.live)
            DsChatIcon(icon, size = DsDimens.ChatIconSm, tint = DsColors.T1)
            Text(word ?: title, style = DsType.Control.copy(color = DsColors.T1), maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            if (named && word == null) DsIcon("pencil", size = DsDimens.NamedMark, tint = DsColors.T3, contentDescription = DS_NAMED_MARK)
            if (since > 0) DsWorkTimer(since)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.PhToolsGap), content = tools)
    }
}
