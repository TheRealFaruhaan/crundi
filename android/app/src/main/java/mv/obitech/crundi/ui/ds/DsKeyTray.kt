package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * One key of the terminal's key tools: what it shows, what it is called for a
 * screen reader, and the key name sent (the web's termSendKey names, which
 * TermKeyMap turns into bytes). `arrow` is the angle of the set's `arrow-up`
 * drawn in its place (0 up, 90 right, 180 down, 270 left), null for words.
 */
@Immutable
data class DsKey(val label: String, val send: String, val said: String = label, val arrow: Float? = null)

/**
 * Today's seventeen keys in their three groups (design system › Terminal
 * panel): Esc, Tab, Shift Tab | Ctrl C, Ctrl Z, Ctrl A, Ctrl E, Ctrl D,
 * Ctrl L, Space | Home, End, Up, Left, Enter, Right, Down.
 */
val DsKeyGroups: List<List<DsKey>> = listOf(
    listOf(DsKey("Esc", "Escape", "Escape"), DsKey("Tab", "Tab"), DsKey("Shift Tab", "shift+tab")),
    listOf("c", "z", "a", "e", "d", "l").map { DsKey("Ctrl " + it.uppercase(), "ctrl+$it") } + DsKey("Space", "Space"),
    listOf(
        DsKey("Home", "Home"), DsKey("End", "End"),
        DsKey("", "ArrowUp", "Up", arrow = 0f), DsKey("", "ArrowLeft", "Left", arrow = 270f),
        DsKey("Enter", "Enter"),
        DsKey("", "ArrowRight", "Right", arrow = 90f), DsKey("", "ArrowDown", "Down", arrow = 180f),
    ),
)

/**
 * The key tools tray (the web's ds-keys) above a terminal's field on phones: the three groups in a wrap, 12 apart
 * across and down, keys 6 apart within a group, across and between a group's own wrapped rows, so a wrapped group
 * still reads as one (F175, the design system's answer 28). Padding 8, on --bg1. Keys are keycaps at 32 high
 * (ds-kbd--key); the arrows are the set's arrow turned, at 12. `onKey` gets the key's name (TermKeyMap.bytes makes
 * the bytes, as today).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DsKeyTray(
    onKey: (String) -> Unit,
    modifier: Modifier = Modifier,
    groups: List<List<DsKey>> = DsKeyGroups,
    /** The tray's own padding: 8, or none inside a terminal's foot, whose 8 it sits in (the web's .shl-tin__keys). */
    padding: Dp = DsDimens.KeyTrayPad,
    /** Each group on rows of its own (a terminal's foot on the phone: the web's .ds-keys__grp at 100% under 641). */
    groupRows: Boolean = false,
) {
    FlowRow(
        modifier.fillMaxWidth().background(DsColors.Bg1).padding(padding),
        horizontalArrangement = Arrangement.spacedBy(DsDimens.KeyGroupGap),
        verticalArrangement = Arrangement.spacedBy(DsDimens.KeyGroupGap),
    ) {
        for (g in groups) {
            FlowRow(if (groupRows) Modifier.fillMaxWidth() else Modifier, horizontalArrangement = Arrangement.spacedBy(DsDimens.KeyGap), verticalArrangement = Arrangement.spacedBy(DsDimens.KeyGap)) {
                for (k in g) DsTrayKey(k, { onKey(k.send) })
            }
        }
    }
}

/**
 * One key: a clickable keycap 32 high, at least 36 wide, padding 0 8 (the web's
 * ds-kbd--key), the hairline with its 2 wide bottom edge, mono 12 / 500 in --t2;
 * pressed --bg3.
 */
@Composable
fun DsTrayKey(key: DsKey, onClick: () -> Unit, modifier: Modifier = Modifier, interactionSource: MutableInteractionSource? = null) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val fill = dsColor(if (pressed) DsColors.Pressed else Color.Transparent)
    Box(
        modifier
            .dsFocusRing(focused, DsDimens.ShapeKbd)
            .height(DsDimens.KeyH)
            .widthIn(min = DsDimens.KeyMinW)
            .drawBehind {
                val r = CornerRadius(DsDimens.RKbd.toPx())
                val line = DsDimens.Hairline.toPx()
                val outer = RoundRect(Rect(0f, 0f, size.width, size.height), r)
                val inner = RoundRect(Rect(line, line, size.width - line, size.height - DsDimens.KbdBottomEdge.toPx()), CornerRadius((r.x - line).coerceAtLeast(0f)))
                drawPath(Path().apply { addRoundRect(outer) }, fill)
                drawPath(Path().apply { op(Path().apply { addRoundRect(outer) }, Path().apply { addRoundRect(inner) }, PathOperation.Difference) }, DsColors.Line2)
            }
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = key.said }
            .padding(start = DsDimens.KeyPadH, end = DsDimens.KeyPadH, bottom = DsDimens.KbdBottomEdge - DsDimens.Hairline),
        contentAlignment = Alignment.Center,
    ) {
        if (key.arrow != null) DsIcon("arrow-up", Modifier.rotate(key.arrow), size = DsDimens.KeyArrow, tint = DsColors.T2)
        else Text(key.label, style = DsType.MonoSmall.copy(color = DsColors.T2, fontSize = 12.sp, lineHeight = 12.sp), maxLines = 1, softWrap = false)
    }
}
