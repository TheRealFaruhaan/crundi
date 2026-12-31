package mv.obitech.crundi.ui.ds

import android.net.Uri
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.content.MediaType
import androidx.compose.foundation.content.consume
import androidx.compose.foundation.content.contentReceiver
import androidx.compose.foundation.content.hasMediaType
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.KeyboardActionHandler
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * A one-line text field: a 40 high box on --bg2 with a hairline, radius 8,
 * the text at 13. `placeholder` says what happens ("Jump to a panel, card or
 * chat"), not "Search…". `leadingIcon` is an ICON_PATHS name; `trailing` is
 * a small control at the end (a keycap, an icon button).
 *
 * Disabled, the whole box is at 40% once and what is in `trailing` is
 * disabled with it, needing no `enabled` of its own.
 *
 * In focus the box takes the focus outline. `isError` turns its border
 * --bad; say what is wrong in words beside it (`errorText` is what a screen
 * reader is told).
 */
/**
 * The height of a form's fields and selects where the form sets one: a wide dialog sets 32, so its fields and selects
 * are one height (the web's ds-field--32 in .ds-dlg); elsewhere null: fields 40, selects as [dsFieldHeight].
 */
val LocalDsFormFieldH = androidx.compose.runtime.staticCompositionLocalOf<Dp?> { null }

@Composable
fun DsTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    leadingIcon: String? = null,
    enabled: Boolean = true,
    isError: Boolean = false,
    errorText: String = "Not valid",
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    interactionSource: MutableInteractionSource? = null,
    /** Its words in mono (a branch, a path: the web's form field `mono`). */
    mono: Boolean = false,
    trailing: (@Composable () -> Unit)? = null,
) {
    val words = if (mono) DsType.Control.copy(fontFamily = DsType.Mono) else DsType.Control
    val src = dsSource(interactionSource)
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = able,
        singleLine = true,
        textStyle = words,
        cursorBrush = SolidColor(DsColors.T1),
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        interactionSource = src,
        modifier = modifier
            .alpha(dsFade(enabled))
            .dsFocusRing(focused && able, DsDimens.ShapeField)
            .semantics { if (isError) error(errorText) },
        decorationBox = { inner ->
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = LocalDsFormFieldH.current ?: DsDimens.HField)
                    .background(DsColors.Bg2, DsDimens.ShapeField)
                    .border(DsDimens.Hairline, if (isError) DsColors.Bad else DsColors.Line2, DsDimens.ShapeField)
                    // The hairline lies outside the padding, as on the web: 1 + 12 to the text.
                    .padding(horizontal = DsDimens.Hairline + DsDimens.FieldPadH),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.FieldGap),
            ) {
                if (leadingIcon != null) DsIcon(leadingIcon, size = DsDimens.FieldIcon, tint = DsColors.T3)
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (value.isEmpty()) Text(placeholder, style = words.copy(color = DsColors.T3), maxLines = 1)
                    inner()
                }
                // A disabled field's tool is disabled with it, and the box has faded once: the tool does not fade again.
                if (trailing != null) CompositionLocalProvider(LocalDsEnabled provides able) { trailing() }
            }
        },
    )
}

/**
 * The composer: a box of radius 12 on --bg2 holding the text and, under it,
 * a tools row (`bar`: pills, icon buttons, the split button). The text starts
 * 36 high and grows with what is typed up to 40% of the screen's height,
 * then scrolls. In focus the box takes the focus outline.
 *
 * Disabled, the whole box is at 40% and everything in it is disabled with
 * it, for a finger, a keyboard and a screen reader: the Ds controls of the
 * tools row need no `enabled` of their own.
 */
@Composable
fun DsComposerField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    enabled: Boolean = true,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    interactionSource: MutableInteractionSource? = null,
    /** The text's least height, and its most as a share of the screen's height (the chat composer's by default). */
    minText: Dp = DsDimens.ComposerMinText,
    maxShare: Float = DsDimens.ComposerMaxShare,
    bar: @Composable RowScope.() -> Unit = {},
) {
    val src = dsSource(interactionSource)
    val able = dsEnabled(enabled)
    val tallest = (LocalConfiguration.current.screenHeightDp * maxShare).dp.coerceAtLeast(minText)
    ComposerBox(modifier, src, enabled, bar) {
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            enabled = able,
            textStyle = DsType.Body,
            cursorBrush = SolidColor(DsColors.T1),
            keyboardOptions = keyboardOptions,
            keyboardActions = keyboardActions,
            interactionSource = src,
            modifier = Modifier.fillMaxWidth().heightIn(min = minText, max = tallest),
            decorationBox = { inner ->
                Box {
                    if (value.isEmpty()) Text(placeholder, style = DsType.Body.copy(color = DsColors.T3), maxLines = 1)
                    inner()
                }
            },
        )
    }
}

/**
 * The composer over a [TextFieldState] (the chat's box): the same look as the
 * other, and it can take pictures (build spec 3, 3.3.2): `onImages` gets the
 * addresses of pictures the keyboard puts in (its picture or GIF picker) or a
 * paste brings, to upload as attachments. Null takes none. Only a field over a
 * state can be offered them by the keyboard. `onKeyboardAction` is the
 * keyboard's action key (Send, when Enter sends).
 */
@Composable
fun DsComposerField(
    state: TextFieldState,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    enabled: Boolean = true,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    onKeyboardAction: KeyboardActionHandler? = null,
    interactionSource: MutableInteractionSource? = null,
    minText: Dp = DsDimens.ComposerMinText,
    maxShare: Float = DsDimens.ComposerMaxShare,
    onImages: ((List<Uri>) -> Unit)? = null,
    /** Drawn in the field's place while it is given (the recorder, 3.3.5): the box and its bar stay where they are. */
    inPlace: (@Composable () -> Unit)? = null,
    bar: @Composable RowScope.() -> Unit = {},
) {
    val src = dsSource(interactionSource)
    val able = dsEnabled(enabled)
    val tallest = (LocalConfiguration.current.screenHeightDp * maxShare).dp.coerceAtLeast(minText)
    ComposerBox(modifier, src, enabled, bar) {
        if (inPlace != null) {
            Box(Modifier.fillMaxWidth().heightIn(min = maxOf(minText, DsDimens.RecH)), contentAlignment = Alignment.CenterStart) { inPlace() }
            return@ComposerBox
        }
        BasicTextField(
            state = state,
            enabled = able,
            textStyle = DsType.Body,
            cursorBrush = SolidColor(DsColors.T1),
            keyboardOptions = keyboardOptions,
            onKeyboardAction = onKeyboardAction,
            interactionSource = src,
            modifier = Modifier.fillMaxWidth().heightIn(min = minText, max = tallest).then(if (onImages != null) Modifier.dsImageReceiver(onImages) else Modifier),
            decorator = { inner ->
                Box {
                    if (state.text.isEmpty()) Text(placeholder, style = DsType.Body.copy(color = DsColors.T3), maxLines = 1)
                    inner()
                }
            },
        )
    }
}

/** The composer's box round its field, and the tools row under it. */
@Composable
private fun ComposerBox(modifier: Modifier, src: MutableInteractionSource, enabled: Boolean, bar: @Composable RowScope.() -> Unit, field: @Composable () -> Unit) {
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    Column(
        modifier
            .alpha(dsFade(enabled))
            .dsFocusRing(focused && able, DsDimens.ShapeComposer)
            .background(DsColors.Bg2, DsDimens.ShapeComposer)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeComposer)
            // The hairline lies outside the padding on all four sides, as on the web.
            .padding(DsDimens.Hairline)
            .padding(PaddingValues(start = DsDimens.ComposerPadStart, top = DsDimens.ComposerPadTop, end = DsDimens.ComposerPadEnd, bottom = DsDimens.ComposerPadBottom)),
    ) {
        field()
        CompositionLocalProvider(LocalDsEnabled provides able) {
            Row(
                Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.ComposerBarGap),
                content = bar,
            )
        }
    }
}

/** Takes pictures the keyboard puts in (or a paste) and hands their addresses to [onImages]; anything else goes on as text. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Modifier.dsImageReceiver(onImages: (List<Uri>) -> Unit): Modifier {
    val take by rememberUpdatedState(onImages)
    return contentReceiver { content ->
        if (!content.hasMediaType(MediaType.Image)) return@contentReceiver content
        val got = ArrayList<Uri>()
        val rest = content.consume { item -> item.uri?.let { got += it; true } ?: false }
        if (got.isNotEmpty()) take(got)
        rest
    }
}

/**
 * A checkbox (the web's ds-check; build spec 7a 1.2, O9): a 16 box, radius 4, a --line-2 hairline; checked, a
 * --t1 fill with a 12 tick in --bg0 (stroke 2). The `label` at 12.5 in --t2, 8 away, and the whole is the thing
 * to touch, 44 high at least on touch. Disabled at 40%.
 */
@Composable
fun DsCheckbox(
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    enabled: Boolean = true,
    interactionSource: MutableInteractionSource? = null,
    /** No 32 reach of its own: a subtask's box, where the whole row is the target (the web's 16 box in a 24 row). */
    compact: Boolean = false,
) {
    val src = dsSource(interactionSource)
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    Row(
        modifier
            .alpha(dsFade(enabled))
            .heightIn(min = if (compact) DsPlanningDimens.CheckBox else DsPlanningDimens.CheckTouch)
            .toggleable(value = checked, interactionSource = src, indication = null, enabled = able, role = Role.Checkbox, onValueChange = { if (able) onChange(it) }),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsPlanningDimens.CheckLabelGap),
    ) {
        Box(
            Modifier
                .dsFocusRing(focused && able, DsPlanningDimens.CheckShape)
                .size(DsPlanningDimens.CheckBox)
                .background(dsColor(if (checked) DsColors.T1 else Color.Transparent), DsPlanningDimens.CheckShape)
                .border(DsDimens.Hairline, if (checked) DsColors.T1 else DsColors.Line2, DsPlanningDimens.CheckShape),
            contentAlignment = Alignment.Center,
        ) {
            if (checked) mv.obitech.crundi.ui.icons.CrundiIcon("check", size = DsPlanningDimens.CheckTick, tint = DsColors.Bg0)
        }
        if (label != null) Text(label, style = DsType.Desc, maxLines = 2, overflow = TextOverflow.Ellipsis)
    }
}

/** A field's label (the web's ds-label): 12 in --t2, 8 over the field it names. */
@Composable
fun DsFieldLabel(text: String, modifier: Modifier = Modifier) {
    Text(text, style = DsType.Meta.copy(color = DsColors.T2, fontSize = DsPlanningDimens.FieldLabel), modifier = modifier.padding(bottom = DsPlanningDimens.FieldLabelGap))
}

/**
 * A field's note (the web's ds-field__note): 12 in --t3, at the field's end ("of 1M", "optional"). With [under], a
 * line of its own under a field (the web's .ds-dlg__d, and .ds-dlg__err when [bad]): 8 below the field, clear of its
 * focus ring, and 4 above what follows, so it never sits on the next field's label or the foot's buttons; it wraps.
 */
@Composable
fun DsFieldNote(text: String, modifier: Modifier = Modifier, bad: Boolean = false, mono: Boolean = false, under: Boolean = false) {
    val style = DsType.Meta.copy(fontSize = DsPlanningDimens.FieldNote).let { if (bad) it.copy(color = DsColors.Bad) else it }
    val m = if (under) modifier.padding(top = DsDimens.S2, bottom = DsDimens.S1) else modifier
    // A folder (New worktree's line, the web's .shl-wt-new__at): in mono, wrapping where it must rather than cut.
    if (mono) Text(text, style = style.copy(fontFamily = DsType.Mono), modifier = m)
    else if (under) Text(text, style = style, modifier = m)
    else Text(text, style = style, maxLines = 1, softWrap = false, modifier = m)
}

/**
 * A field that opens a choice (the web's ds-field--select): the value at 13 (12.5 with `small`, 28 high) and a 12
 * chevron at its end, in a field's box 32 high (28), 12 at the start and 8 at the end. `note` is a quiet word
 * before the chevron. `open` is while its menu or sheet shows.
 */
@Composable
fun DsSelectField(
    value: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    small: Boolean = false,
    placeholder: String = "",
    note: String? = null,
    open: Boolean = false,
    enabled: Boolean = true,
    label: String? = null,
    interactionSource: MutableInteractionSource? = null,
    /** An icon before the value (the web's MenuField icon: Reports to's crown), 14 in --t3. */
    icon: String? = null,
    /** The icon's colour: --t3, or a role's (the start form's Factory crown). */
    iconTint: androidx.compose.ui.graphics.Color = DsColors.T3,
    iconSize: Dp = DsDimens.IconRow,
    /** The value with its own spans (a date with its time in mono); [value] is still what a screen reader hears. */
    rich: AnnotatedString? = null,
    /** As high as the field beside it (40 on a phone's bar). */
    height: Dp? = null,
    /** The icon and the chevron alone, where the bar has no room for the value: [label] says it. */
    iconOnly: Boolean = false,
) {
    val src = dsSource(interactionSource)
    val focused by src.collectIsFocusedAsState()
    val pressed by src.collectIsPressedAsState()
    val able = dsEnabled(enabled)
    // A form's one height: 40 on the phone beside its 40 fields, 32 in a wide dialog (UAT 7c, part 1 line 1).
    val h = height ?: if (small) DsPlanningDimens.Field28 else LocalDsFormFieldH.current ?: dsFieldHeight()
    val style = DsType.Control.copy(fontSize = if (small) DsPlanningDimens.FieldText28 else DsPlanningDimens.FieldText32)
    Row(
        modifier
            .alpha(dsFade(enabled))
            .dsFocusRing(focused && able, DsDimens.ShapeField)
            .heightIn(min = h)
            .background(dsColor(if (open || (pressed && able)) DsColors.Pressed else DsColors.Bg2), DsDimens.ShapeField)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeField)
            .clickable(interactionSource = src, indication = null, enabled = able, role = Role.DropdownList, onClick = dsGuard(able, onClick))
            .then(if (label != null) Modifier.semantics { contentDescription = "$label: ${value.ifEmpty { placeholder }}" } else Modifier)
            .padding(start = DsDimens.Hairline + DsPlanningDimens.FieldPadStart, end = DsDimens.Hairline + DsPlanningDimens.FieldPadEnd),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.FieldGap),
    ) {
        if (icon != null) DsIcon(icon, size = iconSize, tint = iconTint)
        if (!iconOnly) Text(rich ?: AnnotatedString(value.ifEmpty { placeholder }), style = style.copy(color = if (value.isEmpty()) DsColors.T3 else DsColors.T1), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        if (note != null) DsFieldNote(note)
        DsIcon("chevron-down", size = DsPlanningDimens.FieldChev, tint = DsColors.T3)
    }
}

/**
 * A text area (the web's ds-area): radius 8 as the fields, padding 12 (8 12 with `panel`, in a side panel), the text at 12.5 /
 * 1.6, on --bg2 with a --line-2 hairline, growing with its text from `minLines` to `maxLines` and then scrolling.
 * The focus ring while it has focus.
 */
@Composable
fun DsTextArea(
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    panel: Boolean = false,
    minLines: Int = 3,
    maxLines: Int = 12,
    enabled: Boolean = true,
    mono: Boolean = false,
    interactionSource: MutableInteractionSource? = null,
) {
    val src = dsSource(interactionSource)
    val focused by src.collectIsFocusedAsState()
    val able = enabled && LocalDsEnabled.current
    val readOnly = LocalDsReadOnly.current
    val base = DsType.Desc.copy(color = if (readOnly) DsColors.T2 else DsColors.T1, fontSize = DsPlanningDimens.AreaText, lineHeight = DsPlanningDimens.AreaText * DsPlanningDimens.AreaLine)
    val style = if (mono) base.merge(DsType.Figures).copy(fontFamily = DsType.Mono) else base
    BasicTextField(
        value = value,
        onValueChange = onChange,
        enabled = able,
        readOnly = readOnly,
        minLines = minLines,
        maxLines = maxLines,
        textStyle = style,
        cursorBrush = SolidColor(DsColors.T1),
        interactionSource = src,
        modifier = modifier.alpha(if (able || !LocalDsEnabled.current) 1f else DsDimens.DisabledAlpha).dsFocusRing(focused && able, DsPlanningDimens.AreaShape),
        decorationBox = { inner ->
            Box(
                Modifier
                    .fillMaxWidth()
                    .background(DsColors.Bg2, DsPlanningDimens.AreaShape)
                    .border(DsDimens.Hairline, DsColors.Line2, DsPlanningDimens.AreaShape)
                    .padding(DsDimens.Hairline)
                    .padding(
                        horizontal = if (panel) DsPlanningDimens.AreaPadPanelH else DsPlanningDimens.AreaPad,
                        vertical = if (panel) DsPlanningDimens.AreaPadPanelV else DsPlanningDimens.AreaPad,
                    ),
            ) {
                if (value.isEmpty()) Text(placeholder, style = style.copy(color = DsColors.T3))
                inner()
            }
        },
    )
}
