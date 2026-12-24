package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * The small text field (the web's ds-field in a widget): 32 high, 44 where touch is the pointer ([touch]),
 * radius 8, --bg2 with a --line-2 edge (--bad while [error] is set), 13 text (mono figures when [mono]); an
 * optional 14 icon before the text and a [trailing] piece after it; up to 6 lines when [multiline]. The focus
 * ring shows only while the text has focus. A screen reader hears [error] as the field's error.
 *
 * [height] is one of the planning screens' sizes (the web's ds-field--32 at 13 and ds-field--28 at 12.5; build
 * spec 7a 1.2): the box that high (still 44 with [touch]), 12 at the start and 8 at the end.
 */
@Composable
fun DsSmallField(
    value: String,
    onChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    placeholder: String = "",
    mono: Boolean = false,
    multiline: Boolean = false,
    error: String? = null,
    enabled: Boolean = true,
    touch: Boolean = false,
    leading: String? = null,
    keyboard: KeyboardOptions = KeyboardOptions.Default,
    actions: KeyboardActions = KeyboardActions.Default,
    trailing: (@Composable () -> Unit)? = null,
    onFocus: (Boolean) -> Unit = {},
    focus: FocusRequester? = null,
    height: Dp? = null,
    /** Shown, selectable, not editable (the web's ff-field--ro: a person's department worked out from the flow), its words in --t2. */
    readOnly: Boolean = false,
    /** The [leading] icon's size: 14, 13 in a search. */
    leadingSize: Dp = DsDimens.FieldIcon,
    /** The text in the field's middle (the time over a picker's columns). */
    centred: Boolean = false,
    /** How the text is shown (a secret's dots: DsSecretField). */
    shownAs: VisualTransformation = VisualTransformation.None,
    /** With [multiline]: this high at least (a secret's value, 3). */
    minLines: Int = 1,
) {
    @Suppress("NAME_SHADOWING") val readOnly = readOnly || LocalDsReadOnly.current
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    val small = height != null && height < DsPlanningDimens.Field32
    val text = if (small) DsType.Control.copy(fontSize = DsPlanningDimens.FieldText28) else DsType.Control
    val style = (if (mono) text.merge(DsType.Figures).copy(fontFamily = DsType.Mono) else text).let { if (readOnly) it.copy(color = DsColors.T2) else it }.let { if (centred) it.copy(textAlign = TextAlign.Center) else it }
    BasicTextField(
        value = value,
        onValueChange = onChange,
        enabled = enabled,
        readOnly = readOnly,
        singleLine = !multiline,
        minLines = if (multiline) minLines else 1,
        maxLines = if (multiline) DsWidgetDimens.MultilineLines else 1,
        textStyle = style,
        cursorBrush = SolidColor(DsColors.T1),
        visualTransformation = shownAs,
        keyboardOptions = keyboard,
        keyboardActions = actions,
        interactionSource = src,
        modifier = modifier
            .then(if (focus != null) Modifier.focusRequester(focus) else Modifier)
            .onFocusChanged { onFocus(it.isFocused) }
            .dsFocusRing(focused && enabled, DsDimens.ShapeField)
            .semantics { if (error != null) error(error) },
        decorationBox = { inner ->
            Row(
                Modifier.fillMaxWidth().dsFieldBox(touch, error != null, height)
                    .then(
                        if (height != null) Modifier.padding(start = DsDimens.Hairline + DsPlanningDimens.FieldPadStart, end = DsDimens.Hairline + DsPlanningDimens.FieldPadEnd, top = if (multiline) DsDimens.S2 - DsDimens.S05 else 0.dp, bottom = if (multiline) DsDimens.S2 - DsDimens.S05 else 0.dp)
                        else Modifier.padding(horizontal = DsDimens.Hairline + DsDimens.S3 - DsDimens.S05, vertical = if (multiline) DsDimens.S2 - DsDimens.S05 else 0.dp),
                    ),
                verticalAlignment = if (multiline) Alignment.Top else Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.FieldGap),
            ) {
                if (leading != null) DsIcon(leading, size = leadingSize, tint = DsColors.T3)
                Box(Modifier.weight(1f), contentAlignment = if (multiline) Alignment.TopStart else Alignment.CenterStart, propagateMinConstraints = centred) {
                    if (value.isEmpty()) Text(placeholder, style = style.copy(color = DsColors.T3), maxLines = 1, modifier = if (centred) Modifier.fillMaxWidth() else Modifier)
                    inner()
                }
                trailing?.invoke()
            }
        },
    )
}

/**
 * A field's box, shared by the small text field and the fields that open a choice (a native widget's date field,
 * its stepper): 32 high (44 to touch), radius 8, --bg2 with a --line-2 edge, --bad while in error.
 */
fun Modifier.dsFieldBox(touch: Boolean, error: Boolean, height: Dp? = null): Modifier =
    this.heightIn(min = if (touch) DsWidgetDimens.FieldTouch else height ?: DsWidgetDimens.Field)
        .background(DsColors.Bg2, DsDimens.ShapeField)
        .border(DsDimens.Hairline, if (error) DsColors.Bad else DsColors.Line2, DsDimens.ShapeField)
