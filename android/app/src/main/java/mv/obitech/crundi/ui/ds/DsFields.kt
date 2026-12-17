package mv.obitech.crundi.ui.ds

import android.net.Uri
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.content.MediaType
import androidx.compose.foundation.content.consume
import androidx.compose.foundation.content.contentReceiver
import androidx.compose.foundation.content.hasMediaType
import androidx.compose.runtime.rememberUpdatedState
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
    trailing: (@Composable () -> Unit)? = null,
) {
    val src = dsSource(interactionSource)
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    BasicTextField(
        value = value,
        onValueChange = onValueChange,
        enabled = able,
        singleLine = true,
        textStyle = DsType.Control,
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
                    .heightIn(min = DsDimens.HField)
                    .background(DsColors.Bg2, DsDimens.ShapeField)
                    .border(DsDimens.Hairline, if (isError) DsColors.Bad else DsColors.Line2, DsDimens.ShapeField)
                    // The hairline lies outside the padding, as on the web: 1 + 12 to the text.
                    .padding(horizontal = DsDimens.Hairline + DsDimens.FieldPadH),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.FieldGap),
            ) {
                if (leadingIcon != null) DsIcon(leadingIcon, size = DsDimens.FieldIcon, tint = DsColors.T3)
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (value.isEmpty()) Text(placeholder, style = DsType.Control.copy(color = DsColors.T3), maxLines = 1)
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
