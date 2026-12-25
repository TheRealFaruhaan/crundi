package mv.obitech.crundi.ui.ds

import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Modifier

/*
 * A menu given as one list of items, drawn as the system's menu by its control on a wide screen and as a sheet on
 * the phone (build spec 7b, 7: "Desktop menus are sheets on the phone"). The same items, order and words either way:
 * an item that cannot be used keeps its place and says why under it (4.3), a destructive one is last in --bad.
 * Every Git menu (a changed file's, a commit's, a branch's, the head's "…") is one of these lists.
 */

/** One entry of a [DsActionMenu]: an item or a separator. */
@Immutable
sealed interface DsAct

/**
 * An item. [why]: it cannot be used now, and this says why under it (it keeps its place). [value]: a figure or word
 * at its end ("2"). [ticked]: one of a set of choices (a filter's branches). [description]: a line under it.
 */
@Immutable
data class DsActItem(
    val label: String,
    val icon: String? = null,
    val danger: Boolean = false,
    val why: String? = null,
    val description: String? = null,
    val value: String? = null,
    val ticked: Boolean? = null,
    /** Choosing it leaves the menu open (a filter's ticks). */
    val keepOpen: Boolean = false,
    /** The key that chooses it, by a menu with a keyboard ("Enter"); not on a sheet, and not with a [value]. */
    val keycap: String? = null,
    val onClick: () -> Unit,
) : DsAct

/** A line between groups. */
data object DsActSep : DsAct

/** The items with a separator only between groups that both have items (none first, last or twice). */
fun dsActs(vararg groups: List<DsActItem>): List<DsAct> =
    groups.filter { it.isNotEmpty() }.flatMapIndexed { i, g -> if (i == 0) g else listOf(DsActSep) + g }

/**
 * The menu: [DsMenu] by its control (put it beside the control, in the same Box), or [DsBottomSheet] on the phone.
 * [title] heads the sheet (the file's or commit's name), and the menu when given.
 */
@Composable
fun DsActionMenu(
    expanded: Boolean,
    onDismiss: () -> Unit,
    items: List<DsAct>,
    modifier: Modifier = Modifier,
    title: String? = null,
    alignEnd: Boolean = false,
    phone: Boolean = dsPhone(),
) {
    if (!expanded) return
    if (phone) DsBottomSheet(onDismiss, modifier, title = title) { DsActionRows(items, onDismiss) }
    else DsMenu(true, onDismiss, modifier, title = title, alignEnd = alignEnd) { DsActionItems(items, onDismiss) }
}

/** The items as menu items (also for pictures of an open menu). */
@Composable
fun DsActionItems(items: List<DsAct>, onDismiss: () -> Unit) {
    for (a in items) when (a) {
        DsActSep -> DsMenuSeparator()
        is DsActItem -> DsMenuItem(
            a.label, { if (!a.keepOpen) onDismiss(); a.onClick() },
            description = a.why ?: a.description, unavailable = a.why != null, danger = a.danger, icon = a.icon,
            selected = a.ticked,
            keycap = a.keycap?.takeIf { a.value == null && a.ticked == null },
            trailing = a.value?.let { v -> { DsMenuValue(v, mono = v.any(Char::isDigit)) } },
        )
    }
}

/** The items as sheet rows. */
@Composable
fun DsActionRows(items: List<DsAct>, onDismiss: () -> Unit) {
    for (a in items) when (a) {
        DsActSep -> DsSheetSeparator()
        is DsActItem -> DsSheetRow(
            a.icon, a.label, { if (!a.keepOpen) onDismiss(); a.onClick() },
            value = a.value, danger = a.danger, description = a.why ?: a.description, unavailable = a.why != null,
            ticked = a.ticked,
        )
    }
}
