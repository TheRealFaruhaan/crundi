package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** One step of a breadcrumb: its words, whether they are an id (mono), and what touching it does (null for the current). */
data class DsCrumb(val text: String, val mono: Boolean = false, val onClick: (() -> Unit)? = null)

/**
 * A screen's bar (the web's ds-bar; build spec 7a 1.2): 48 high, padding 0 12 0 16, its parts 12 apart, a
 * hairline under it. The breadcrumb first (`crumbs`, a DsBreadcrumb), then the space, then `meta` (a DsBarMeta),
 * then the bar's own buttons (`actions`).
 */
@Composable
fun DsScreenBar(
    modifier: Modifier = Modifier,
    crumbs: @Composable RowScope.() -> Unit,
    meta: (@Composable RowScope.() -> Unit)? = null,
    actions: (@Composable RowScope.() -> Unit)? = null,
    /** 16; 4 before a Back button (DsPageBar). */
    padStart: androidx.compose.ui.unit.Dp = DsPlanningDimens.BarPadStart,
) {
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = DsPlanningDimens.BarH)
            .drawBehind {
                val h = DsDimens.Hairline.toPx()
                drawLine(DsColors.Line, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h)
            }
            .padding(start = padStart, end = DsPlanningDimens.BarPadEnd),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.BarGap),
    ) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, content = crumbs)
        if (meta != null) meta()
        if (actions != null) actions()
    }
}

/**
 * A breadcrumb (the web's ds-crumbs): a 15 icon in --t3, the earlier steps at 13 in --t2 (each a button), "/" in
 * --t3 between them, the current step at 13 / 500 in --t1 (an id in mono), 8 apart. The current step is the
 * screen's heading; earlier ones give way first when the bar is narrow.
 */
@Composable
fun DsBreadcrumb(steps: List<DsCrumb>, modifier: Modifier = Modifier, icon: String? = null) {
    val base = DsType.Control.copy(fontSize = DsPlanningDimens.CrumbText)
    fun style(c: DsCrumb, last: Boolean) = (if (c.mono) base.merge(DsType.Figures).copy(fontFamily = DsType.Mono) else base).copy(
        color = if (last) DsColors.T1 else DsColors.T2,
        fontWeight = if (last) FontWeight.Medium else FontWeight.Normal,
    )
    // The current step is measured first and the earlier ones share what is left: they give way first.
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.CrumbGap)) {
        Row(Modifier.weight(1f, fill = false), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.CrumbGap)) {
            if (icon != null) DsIcon(icon, size = DsPlanningDimens.CrumbIcon, tint = DsColors.T3)
            steps.dropLast(1).forEach { c ->
                val st = style(c, false)
                if (c.onClick != null) {
                    val src = dsSource(null)
                    val pressed by src.collectIsPressedAsState()
                    val focused by src.collectIsFocusedAsState()
                    Text(
                        c.text,
                        style = st.copy(color = if (pressed) DsColors.T1 else DsColors.T2),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .weight(1f, fill = false)
                            .dsFocusRing(focused, DsDimens.ShapePill)
                            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = c.onClick),
                    )
                } else {
                    Text(c.text, style = st, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                }
                Text("/", style = base.copy(color = DsColors.T3), maxLines = 1, softWrap = false)
            }
        }
        steps.lastOrNull()?.let { c ->
            Text(c.text, style = style(c, true), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
        }
    }
}

/**
 * A bar's meta group: facts at 12 in --t3, figures in --t1 mono (dsFigures with `figure = DsColors.T1`), 16
 * apart, with a 1 by 20 --line separator where DsBarSep is put.
 */
@Composable
fun DsBarMeta(modifier: Modifier = Modifier, content: @Composable RowScope.() -> Unit) {
    CompositionLocalProvider(LocalContentColor provides DsColors.T3, LocalTextStyle provides DsType.Meta.copy(fontSize = DsPlanningDimens.BarMetaText)) {
        Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.BarMetaGap), content = content)
    }
}

/** The bar's 1 by 20 separator (the web's ds-bar's vsep), in --line. */
@Composable
fun DsBarSep(modifier: Modifier = Modifier, colour: Color = DsColors.Line) {
    Box(modifier.width(DsPlanningDimens.BarSepW).height(DsPlanningDimens.BarSepH).background(colour))
}
