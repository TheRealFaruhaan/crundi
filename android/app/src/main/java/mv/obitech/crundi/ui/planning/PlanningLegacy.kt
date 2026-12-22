package mv.obitech.crundi.ui.planning

/*
 * The planning pieces of the old theme that screens of other phases still use (Notes, the mind map, Schedules,
 * the shell's menus): kept here, out of the redesigned files, until those screens move to the design system.
 * No phase 7a screen uses them.
 */

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import mv.obitech.crundi.ui.components.BadgeKind
import mv.obitech.crundi.ui.components.CrundiDivider
import mv.obitech.crundi.ui.components.CrundiIconButton
import mv.obitech.crundi.ui.icons.CrundiIcon
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.Dimens

/**
 * A sheet that rises from the bottom (a phone's stand-in for the desktop's
 * side panels and popovers): --bg-secondary, top corners rounded, a title
 * row with a close cross, and scrolling content.
 */
@Composable
fun PlanningSheet(title: String, onDismiss: () -> Unit, subtitle: String? = null, actions: @Composable () -> Unit = {}, content: @Composable ColumnScope.() -> Unit) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Box(Modifier.fillMaxWidth().clickable(remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, null) { onDismiss() }) {
            SheetCard(title, onDismiss, Modifier.align(Alignment.BottomCenter), subtitle, actions, content)
        }
    }
}

/** The sheet's body without the window: used by [PlanningSheet] and by screenshot tests. */
@Composable
fun SheetCard(title: String, onDismiss: () -> Unit, modifier: Modifier = Modifier, subtitle: String? = null, actions: @Composable () -> Unit = {}, content: @Composable ColumnScope.() -> Unit) {
    val shape = RoundedCornerShape(topStart = Dimens.Radius, topEnd = Dimens.Radius)
    Column(
        modifier
            .fillMaxWidth()
            .background(CrundiColors.BgSecondary, shape)
            .border(Dimens.Hairline, CrundiColors.Border, shape)
            .clickable(remember { androidx.compose.foundation.interaction.MutableInteractionSource() }, null) {}
            .navigationBarsPadding(),
    ) {
        Box(Modifier.fillMaxWidth().padding(top = 8.dp), contentAlignment = Alignment.Center) {
            Box(Modifier.size(width = 36.dp, height = 4.dp).background(CrundiColors.Border, RoundedCornerShape(2.dp)))
        }
        Row(Modifier.fillMaxWidth().padding(start = Dimens.ScreenPad, end = 4.dp, top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title, style = CrundiType.Heading, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (!subtitle.isNullOrEmpty()) Text(subtitle, style = CrundiType.Meta, maxLines = 1)
            }
            actions()
            CrundiIconButton("x", onDismiss, contentDescription = "Close")
        }
        CrundiDivider()
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(Dimens.ScreenPad),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            content = content,
        )
    }
}

/** A row in a sheet's menu: icon and words, red for the destructive ones. */
@Composable
fun MenuRow(text: String, icon: String, onClick: () -> Unit, danger: Boolean = false, enabled: Boolean = true) {
    val c = when { !enabled -> CrundiColors.TextMuted; danger -> CrundiColors.Red; else -> CrundiColors.TextPrimary }
    Row(
        Modifier
            .fillMaxWidth()
            .clip(Dimens.ShapeSm)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        CrundiIcon(icon, size = Dimens.Icon, tint = if (danger && enabled) CrundiColors.Red else CrundiColors.TextSecondary)
        Text(text, style = CrundiType.Body.copy(color = c))
    }
}


/** A small label above a form field, as the desktop's form labels. */
@Composable
fun FieldLabel(text: String, modifier: Modifier = Modifier, hint: String? = null) {
    Column(modifier) {
        Text(text, style = CrundiType.Small.copy(color = CrundiColors.TextSecondary, fontWeight = androidx.compose.ui.text.font.FontWeight.Medium))
        if (hint != null) Text(hint, style = CrundiType.Meta)
    }
}

/** A kanban status, as the desktop colours it. */
fun statusKind(status: String): BadgeKind = when (status) {
    "backlog" -> BadgeKind.Neutral
    "todo" -> BadgeKind.Info
    "in_progress" -> BadgeKind.Warn
    "done" -> BadgeKind.Good
    else -> BadgeKind.Neutral
}

/** The old checkbox (Notes, the factory forms, Cru's settings still use it): 16dp, a 1.5dp border, radius 4; checked = accent with a white tick. */
@Composable
fun PlanningCheckbox(checked: Boolean, onToggle: () -> Unit, size: androidx.compose.ui.unit.Dp = 16.dp) {
    val shape = RoundedCornerShape(4.dp)
    Box(
        Modifier
            .size(size)
            .clip(shape)
            .background(if (checked) CrundiColors.Accent else CrundiColors.BgPrimary)
            .border(1.5.dp, if (checked) CrundiColors.Accent else CrundiColors.TextMuted, shape)
            .clickable(onClick = onToggle),
        contentAlignment = Alignment.Center,
    ) { if (checked) CrundiIcon("check", size = size - 4.dp, tint = androidx.compose.ui.graphics.Color.White) }
}

/** A one-field text dialog body, as the desktop's askText (Notes' link field). */
@Composable
fun TextAskCard(title: String, label: String, initial: String, confirm: String, onDismiss: () -> Unit, multiline: Boolean = false, placeholder: String = "", onSave: (String) -> Unit) {
    var v by remember { mutableStateOf(initial) }
    mv.obitech.crundi.ui.components.DialogCard(title, Modifier.padding(16.dp), confirm = confirm, onConfirm = { if (v.isNotBlank()) onSave(v.trim()) }, onDismiss = onDismiss) {
        FieldLabel(label)
        mv.obitech.crundi.ui.components.CrundiTextField(v, { v = it }, Modifier.fillMaxWidth(), placeholder = placeholder, singleLine = !multiline, minLines = if (multiline) 3 else 1)
    }
}
