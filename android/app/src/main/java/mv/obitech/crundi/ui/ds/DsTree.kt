package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * One row of a tree (the web's ds-tn; build spec 7a 1.2 and 1.5.3): a run's or a factory's people, departments
 * and branches.
 *
 * `level` is 0 to 4 (ds-tn--l1 to --l4): 16 of indent a level and one guide a level. `children` says it holds
 * rows of its own (it then shows a chevron and is one button that folds them); `open` is whether they show.
 * `icon` is the 14 icon before the name in `iconTint` (a Director's crown in --warn, a manager's in the accent),
 * `kind` the quieter word after the name ("manager", "branch"), `sub` the one line under it, in --warn with
 * `subWarn` (waiting). `dept` draws the name in the accent (a department); `inFrame` lays the accent at 4% under
 * the row (inside an open department); `idle` is a row not started yet, at 55%.
 */
data class DsTreeItem(
    val key: String,
    val name: String,
    val level: Int = 0,
    val icon: String? = null,
    val iconTint: Color? = null,
    val kind: String? = null,
    val sub: String? = null,
    val subWarn: Boolean = false,
    val dept: Boolean = false,
    val inFrame: Boolean = false,
    val idle: Boolean = false,
    val children: Boolean = false,
    val open: Boolean = false,
)

/**
 * A tree: its rows one under another between hairlines (a hairline over the first). A row with children folds
 * and unfolds when touched (`onToggle`); one without opens what it stands for (`onOpen`, a person's chat).
 * From a keyboard Up and Down move between the rows, Right unfolds a row (or moves into it), Left folds it (or
 * moves to its parent row).
 *
 * `end` draws a row's state at the end (a dot, a mono timer, a tick, "Unread", a DsTag), 8 apart at 12.5 in
 * --t3. The tree is a Column: a tree of more rows than a screen holds goes in a lazy list of DsTreeRow instead.
 */
@Composable
fun DsTree(
    items: List<DsTreeItem>,
    modifier: Modifier = Modifier,
    onToggle: (DsTreeItem) -> Unit = {},
    onOpen: ((DsTreeItem) -> Unit)? = null,
    end: (@Composable RowScope.(DsTreeItem) -> Unit)? = null,
) {
    val focus = remember(items.size) { List(items.size) { FocusRequester() } }
    Column(
        modifier.fillMaxWidth().drawBehind {
            val h = DsDimens.Hairline.toPx()
            drawLine(DsColors.Line, Offset(0f, h / 2), Offset(size.width, h / 2), h)
        },
    ) {
        items.forEachIndexed { i, it ->
            DsTreeRow(
                it,
                onToggle = { onToggle(it) },
                onOpen = onOpen?.let { open -> { open(it) } },
                end = end?.let { e -> { e(it) } },
                modifier = Modifier
                    .focusRequester(focus[i])
                    .onPreviewKeyEvent { ev ->
                        if (ev.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                        val to = dsTreeKey(items, i, ev.key)
                        when {
                            to is DsTreeMove.Focus -> { focus[to.index].requestFocus(); true }
                            to is DsTreeMove.Toggle -> { onToggle(it); true }
                            else -> false
                        }
                    },
            )
        }
    }
}

/** What a key does on a tree's row (DsTree's keyboard, as the web's CrundiDS.tree). */
sealed interface DsTreeMove {
    data class Focus(val index: Int) : DsTreeMove
    data object Toggle : DsTreeMove
}

/** The move for `key` pressed on row `i` of `items`, or null when the key does nothing there. */
fun dsTreeKey(items: List<DsTreeItem>, i: Int, key: Key): DsTreeMove? {
    val row = items.getOrNull(i) ?: return null
    return when (key) {
        Key.DirectionDown -> if (i + 1 < items.size) DsTreeMove.Focus(i + 1) else null
        Key.DirectionUp -> if (i > 0) DsTreeMove.Focus(i - 1) else null
        Key.DirectionRight -> when {
            row.children && !row.open -> DsTreeMove.Toggle
            row.children && i + 1 < items.size && items[i + 1].level > row.level -> DsTreeMove.Focus(i + 1)
            else -> null
        }
        Key.DirectionLeft -> when {
            row.children && row.open -> DsTreeMove.Toggle
            else -> (i - 1 downTo 0).firstOrNull { items[it].level < row.level }?.let { DsTreeMove.Focus(it) }
        }
        else -> null
    }
}

/** One row of a tree; DsTree lays them out, or a lazy list does for a long one. */
@Composable
fun DsTreeRow(
    item: DsTreeItem,
    modifier: Modifier = Modifier,
    onToggle: () -> Unit = {},
    onOpen: (() -> Unit)? = null,
    interactionSource: MutableInteractionSource? = null,
    end: (@Composable RowScope.() -> Unit)? = null,
    /** A state dot before the name (a stack's containers: running, stopped), in the icon's place. */
    dot: DsDotKind? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val phone = dsPhone()
    val act: (() -> Unit)? = if (item.children) onToggle else onOpen
    val level = item.level.coerceIn(0, 4)
    val tint = DsColors.Accent.copy(alpha = DsPlanningDimens.TreeDeptTint)
    val nameStyle = DsType.Label.copy(
        color = if (item.dept) DsColors.Accent else DsColors.T1,
        fontSize = if (phone) DsPlanningDimens.TreeNamePhone else DsPlanningDimens.TreeName,
        // 1.5 of the size, as the web's (14 → 21 on the phone).
        lineHeight = if (phone) DsPlanningDimens.TreeNamePhone * 1.5f else DsType.Label.lineHeight,
        fontWeight = FontWeight.Medium,
    )
    val subStyle = DsType.Meta.copy(
        color = if (item.subWarn) DsColors.Warn else DsColors.T2,
        fontSize = if (phone) DsPlanningDimens.TreeSubPhone else DsPlanningDimens.TreeSub,
        lineHeight = if (phone) DsType.Control.lineHeight else DsType.Meta.lineHeight,
    )
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = if (phone) DsPlanningDimens.TreeRowMinPhone else DsPlanningDimens.TreeRowMin)
            .background(dsColor(if (pressed && act != null) DsColors.Pressed else if (item.inFrame) tint else Color.Transparent))
            .drawBehind {
                val h = DsDimens.Hairline.toPx()
                drawLine(DsColors.Line, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h)
                if (level > 0) {
                    // One guide a level, at the parent's toggle: 9, 25, 41, 57.
                    val at = (DsPlanningDimens.TreeGuideFirst + DsPlanningDimens.TreeIndent * (level - 1)).toPx() + h / 2
                    val x = if (layoutDirection == LayoutDirection.Ltr) at else size.width - at
                    drawLine(DsColors.Line2, Offset(x, 0f), Offset(x, size.height), h)
                }
            }
            .dsFocusRing(focused, DsDimens.ShapeCtl, inside = true)
            .then(
                when {
                    act != null && item.children -> Modifier
                        .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = act)
                        .semantics {
                            stateDescription = if (item.open) "Expanded" else "Collapsed"
                            if (item.open) collapse { onToggle(); true } else expand { onToggle(); true }
                        }
                    act != null -> Modifier.clickable(interactionSource = src, indication = null, role = Role.Button, onClick = act)
                    else -> Modifier.focusable(interactionSource = src)
                },
            )
            .padding(start = DsPlanningDimens.TreePadH + DsPlanningDimens.TreeIndent * level, end = DsPlanningDimens.TreePadH)
            // The hairline under the row is part of its height, as the web's border-bottom (decision 11: 46.5 for two lines).
            .padding(top = DsPlanningDimens.TreePadV, bottom = DsPlanningDimens.TreePadV + DsDimens.Hairline),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.TreeGap),
    ) {
        Row(
            Modifier.weight(1f).alpha(if (item.idle) DsPlanningDimens.TreeIdleAlpha else 1f),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.TreeGap),
        ) {
            Box(Modifier.size(DsPlanningDimens.TreeToggle), contentAlignment = Alignment.Center) {
                if (item.children) DsIcon("chevron-down", size = DsPlanningDimens.TreeChev, tint = DsColors.T3, modifier = Modifier.rotate(if (item.open) 0f else -90f))
            }
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.TreeIconGap)) {
                    if (dot != null) DsStatusDot(dot)
                    if (item.icon != null) DsIcon(item.icon, size = DsPlanningDimens.TreeIcon, tint = item.iconTint ?: if (item.dept) DsColors.Accent else DsColors.T3)
                    Text(item.name, style = nameStyle, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    if (!item.kind.isNullOrEmpty()) Text(item.kind, style = DsType.Desc.copy(color = DsColors.T3, fontSize = DsPlanningDimens.TreeKind), maxLines = 1, softWrap = false)
                }
                if (!item.sub.isNullOrEmpty()) Text(item.sub, style = subStyle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        if (end != null) {
            CompositionLocalProvider(LocalContentColor provides DsColors.T3, LocalTextStyle provides DsType.Desc.copy(color = DsColors.T3, fontSize = DsPlanningDimens.TreeRt)) {
                Row(
                    Modifier.alpha(if (item.idle) DsPlanningDimens.TreeIdleAlpha else 1f),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.TreeRtGap),
                    content = end,
                )
            }
        }
    }
}

/**
 * A row's "Unread" state at the end of a tree row (a department's result not yet read): the 6 accent dot and
 * the word, 6 apart.
 */
@Composable
fun DsUnread(modifier: Modifier = Modifier, word: String = "Unread") {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.PillGap)) {
        DsStatusDot(DsDotKind.Unread)
        Text(word, style = LocalTextStyle.current.copy(color = DsColors.T1), maxLines = 1, softWrap = false)
    }
}
