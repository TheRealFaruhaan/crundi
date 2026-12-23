package mv.obitech.crundi.ui.ds

import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * The Factories screens' sizes (build spec 7a, 3.2 and 3.8): the desktop's three columns `400 | 1fr | 1fr`, 8 apart
 * and 8 from the edges; a framed panel's head 40 and body padding 16; the start form's option tiles; the
 * attachment chips; the phone's 44 primary.
 */
object DsFactoriesDimens {
    /** Three columns from here up; two under it (Start | Saved, with Runs and Triggers under Saved). */
    val WideMin = 1280.dp
    val ColStart = 400.dp
    val ColGap = DsDimens.S2
    val ColPad = DsDimens.S2
    val PanelHeadH = 40.dp
    val PanelHeadPadStart = DsDimens.S3
    val PanelHeadPadEnd = DsDimens.S1
    val PanelHeadIcon = 15.dp
    val PanelBodyPad = DsDimens.S4
    val PanelFootPadV = DsDimens.S2
    /** The phone's Start a factory, the one 44 primary (the design system's phone primary). */
    val GoPhoneH = DsDimens.Touch
    /** A sheet or a full-screen form on a wide screen keeps to this width (the shared dialog's 680). */
    val FormMax = 680.dp
    val OptPadV = DsDimens.S2
    val OptPadH = DsDimens.S3
    val OptGap = DsDimens.S05
    val ChipMaxText = 200.dp
    val ChipIcon = 12.dp
    val ChipGap = DsDimens.S1
    val DaysField = 64.dp
    val CodePadV = DsDimens.S2
    val CodePadH = DsDimens.S3
}

/**
 * A framed panel with its head (the web's ds-pn with a ds-ph): the kind's icon 15 in --t3, the title 13 / 500, a
 * mono count in --t3, then `tools` at the end, 40 high with a hairline under it; the body 16 in. `fill` gives the
 * body the panel's remaining height (a desktop column), scrolling when `scroll`; `foot` sits under the body with
 * a hairline over it ("6 factories, 1 running").
 */
@Composable
fun DsFramedPanel(
    icon: String,
    title: String,
    modifier: Modifier = Modifier,
    count: String? = null,
    fill: Boolean = true,
    scroll: Boolean = true,
    phone: Boolean = dsPhone(),
    tools: (@Composable RowScope.() -> Unit)? = null,
    foot: (@Composable RowScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    DsPanelFrame(modifier, phone = phone) {
        Column(Modifier.fillMaxWidth().then(if (fill) Modifier.fillMaxHeight() else Modifier)) {
            Row(
                Modifier.fillMaxWidth().height(DsFactoriesDimens.PanelHeadH)
                    .drawBehind { val h = DsDimens.Hairline.toPx(); drawLine(DsColors.Line, Offset(0f, size.height - h / 2), Offset(size.width, size.height - h / 2), h) }
                    .padding(start = DsFactoriesDimens.PanelHeadPadStart, end = DsFactoriesDimens.PanelHeadPadEnd),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                DsIcon(icon, size = DsFactoriesDimens.PanelHeadIcon, tint = DsColors.T3)
                Text(title, style = DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                if (count != null) Text(count, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono), maxLines = 1)
                Spacer(Modifier.weight(1f))
                if (tools != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), content = tools)
            }
            val body = Modifier.fillMaxWidth().then(if (fill) Modifier.weight(1f) else Modifier)
            Column(
                body.then(if (scroll) Modifier.verticalScroll(rememberScrollState()) else Modifier).padding(DsFactoriesDimens.PanelBodyPad),
                content = content,
            )
            if (foot != null) Row(
                Modifier.fillMaxWidth()
                    .drawBehind { val h = DsDimens.Hairline.toPx(); drawLine(DsColors.Line, Offset(0f, h / 2), Offset(size.width, h / 2), h) }
                    .padding(horizontal = DsFactoriesDimens.PanelHeadPadStart, vertical = DsFactoriesDimens.PanelFootPadV),
                verticalAlignment = Alignment.CenterVertically,
                content = foot,
            )
        }
    }
}

/**
 * An option tile with its value (the web's fac-opt: the start form's Start from and When the work is done): the
 * key 12 in --t3 over the value 13 in --t1, a hairline --line edge, radius 8, padding 8 12. With `onClick` it is a
 * choice: a 12 chevron at its end and the pressed fill.
 */
@Composable
fun DsValueTile(label: String, value: AnnotatedString, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, enabled: Boolean = true) {
    Row(
        modifier
            .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)
            .then(if (onClick != null) Modifier.clickable(enabled = enabled, role = Role.DropdownList, onClickLabel = label, onClick = onClick) else Modifier)
            .padding(horizontal = DsFactoriesDimens.OptPadH, vertical = DsFactoriesDimens.OptPadV),
        verticalAlignment = Alignment.Bottom,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(DsFactoriesDimens.OptGap)) {
            Text(label, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(value, style = DsType.Control, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (onClick != null) DsIcon("chevron-down", size = DsPlanningDimens.FieldChev, tint = DsColors.T3)
    }
}

/**
 * An attachment (the web's ds-pill--edge fac-cr__chip): an `image` or `file` icon, the name (ellipsis past 200) and,
 * with `onRemove`, an x that takes it off ("Remove <name>").
 */
@Composable
fun DsFileChip(name: String, image: Boolean, modifier: Modifier = Modifier, onRemove: (() -> Unit)? = null) {
    Row(
        modifier
            .heightIn(min = DsDimens.HPill)
            .background(DsColors.Bg2, DsDimens.ShapePill)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapePill)
            .padding(start = DsDimens.Hairline + DsDimens.PillPadH, end = DsDimens.Hairline + if (onRemove != null) DsDimens.S1 else DsDimens.PillPadH),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsFactoriesDimens.ChipGap),
    ) {
        DsIcon(if (image) "image" else "file", size = DsFactoriesDimens.ChipIcon, tint = DsColors.T3)
        Text(name, style = DsType.Pill.copy(color = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = DsFactoriesDimens.ChipMaxText))
        if (onRemove != null) Box(
            Modifier.size(DsDimens.HPill - DsDimens.S1).clickable(role = Role.Button, onClick = onRemove).semantics { contentDescription = "Remove $name" },
            contentAlignment = Alignment.Center,
        ) { DsIcon("x", size = DsFactoriesDimens.ChipIcon, tint = DsColors.T3) }
    }
}

/** A field's label with "required" after it in --t3 (the web's ds-label with fac-req). */
@Composable
fun DsRequiredLabel(text: String, required: Boolean, modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        DsFieldLabel(text)
        if (required) Text("required", style = DsType.Meta.copy(fontSize = DsPlanningDimens.FieldLabel), modifier = Modifier.padding(bottom = DsPlanningDimens.FieldLabelGap))
    }
}

/** One choice of a [DsSelect]. */
data class DsOption(val value: String, val title: String, val description: String? = null, val enabled: Boolean = true, val icon: String? = null)

/**
 * A select (the web's ds-field--select with its options): the field shows the chosen option's title and `note`; a
 * press opens the options as a menu under it (a sheet on the phone), the chosen one ticked.
 */
@Composable
fun DsSelect(
    value: String,
    options: List<DsOption>,
    onPick: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    note: String? = null,
    small: Boolean = false,
    enabled: Boolean = true,
    placeholder: String = "",
    /** The field's own icon before its value (the web's select icon: Project's folder, Factory's crown). */
    icon: String? = null,
    iconTint: androidx.compose.ui.graphics.Color = DsColors.T3,
    height: Dp? = null,
    iconOnly: Boolean = false,
) {
    var open by remember { mutableStateOf(false) }
    val chosen = options.firstOrNull { it.value == value }
    Box(modifier) {
        DsSelectField(chosen?.title.orEmpty(), { open = true }, if (iconOnly) Modifier else Modifier.fillMaxWidth(), small = small, placeholder = placeholder, note = note, open = open, enabled = enabled, label = label, icon = icon, iconTint = iconTint, height = height, iconOnly = iconOnly)
        if (dsPhone()) {
            if (open) DsBottomSheet(onDismiss = { open = false }, title = label) {
                for (o in options) DsSheetRow(o.icon, o.title, { open = false; onPick(o.value) }, description = o.description, ticked = o.value == value, enabled = o.enabled, unavailable = !o.enabled)
            }
        } else DsMenu(open, { open = false }, title = null) {
            for (o in options) DsMenuItem(o.title, { open = false; onPick(o.value) }, description = o.description, selected = o.value == value, unavailable = !o.enabled, icon = o.icon)
        }
    }
}

/** Code to copy (the web's fac-code): mono 12 in --t1 on --bg2, radius 8, padding 8 12, scrolling sideways, selectable. */
@Composable
fun DsCodeBlock(text: String, modifier: Modifier = Modifier) {
    SelectionContainer(modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl)) {
        Text(
            text, style = DsType.Meta.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T1), softWrap = false,
            modifier = Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = DsFactoriesDimens.CodePadH, vertical = DsFactoriesDimens.CodePadV),
        )
    }
}

/** A read-only value in a field's box (an address, a secret): mono, one line, the `trailing` icon buttons at its end. */
@Composable
fun DsReadOnlyField(value: String, modifier: Modifier = Modifier, height: Dp = DsPlanningDimens.Field32, trailing: (@Composable RowScope.() -> Unit)? = null) {
    Row(
        modifier.fillMaxWidth().heightIn(min = height).background(DsColors.Bg2, DsDimens.ShapeField).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeField)
            .padding(start = DsDimens.Hairline + DsPlanningDimens.FieldPadStart, end = DsDimens.Hairline + DsDimens.S05),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        SelectionContainer(Modifier.weight(1f)) { Text(value, style = DsType.Control.merge(DsType.Figures).copy(fontFamily = DsType.Mono, color = DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis) }
        if (trailing != null) Row(verticalAlignment = Alignment.CenterVertically, content = trailing)
    }
}

/**
 * The question before a step that cannot be taken back, or that loses something (the web's confirmDialog): the
 * shared dialog (a sheet on the phone) with its title and body, then Cancel and the `yes` button (danger when
 * `danger`).
 */
@Composable
fun DsConfirmDialog(title: String, body: String?, yes: String, onYes: () -> Unit, onDismiss: () -> Unit, danger: Boolean = false, icon: String? = null) {
    // The one question every screen asks (DsAsk): its head, body, Cancel and button, so the factories' match the rest.
    DsAsk(DsAskSpec(title, body = body.orEmpty(), confirm = yes, danger = danger), onYes, onDismiss, icon = icon)
}

/** A short line in --t3 (the web's fac-note and fac-cr__hint): a list's empty words, a field's hint. */
@Composable
fun DsNote(text: String, modifier: Modifier = Modifier) {
    Text(text, style = DsType.Meta.copy(color = DsColors.T3), modifier = modifier)
}

/** [DsNote] with figures or code in it (spans in DsType.Figures). */
@Composable
fun DsNote(text: AnnotatedString, modifier: Modifier = Modifier) {
    Text(text, style = DsType.Meta.copy(color = DsColors.T3), modifier = modifier)
}

/**
 * The hidden field: a PIN, a passphrase, a secret's value. The typed text is dots until the eye shows it ([eye]; the
 * factories' unlock dialogs have none), mono for a PIN and for a value of several [lines] (three high, growing to six
 * and then scrolling; hidden, it keeps its line breaks); 32 high, 40 on the phone, --bad while [error]. The keyboard's Done is [onDone]. [passphrase] picks the
 * keyboard (digits for a PIN).
 */
@Composable
fun DsSecretField(
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    passphrase: Boolean = false,
    placeholder: String = "",
    error: String? = null,
    enabled: Boolean = true,
    eye: Boolean = false,
    lines: Boolean = false,
    focus: FocusRequester? = null,
    onDone: () -> Unit = {},
) {
    // Not kept when the screen goes: it comes back hidden.
    var shown by remember { mutableStateOf(false) }
    DsSmallField(
        value, onChange, modifier,
        placeholder = placeholder, mono = !passphrase || lines, multiline = lines, error = error, enabled = enabled, height = dsFieldHeight(),
        keyboard = KeyboardOptions(
            autoCorrectEnabled = false,
            keyboardType = if (passphrase || lines) KeyboardType.Password else KeyboardType.NumberPassword,
            imeAction = if (lines) ImeAction.Default else ImeAction.Done,
        ),
        actions = KeyboardActions(onDone = { onDone() }),
        focus = focus, minLines = if (lines) 3 else 1,
        shownAs = if (shown) VisualTransformation.None else if (lines) DsHiddenLines else PasswordVisualTransformation(),
        trailing = if (!eye) null else { { DsIconButton(if (shown) "eye-off" else "eye", if (shown) "Hide" else "Show", { shown = !shown }, row = true, enabled = enabled) } },
    )
}

/** Dots for a hidden text of several lines: as many as its characters, its line breaks kept. */
object DsHiddenLines : VisualTransformation {
    override fun filter(text: AnnotatedString) = TransformedText(AnnotatedString(text.text.map { if (it == '\n') it else '\u2022' }.joinToString("")), OffsetMapping.Identity)
}
