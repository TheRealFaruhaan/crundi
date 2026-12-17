package mv.obitech.crundi.ui.workspace.terminal

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.isMetaPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.isSpecified
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeyTray
import mv.obitech.crundi.ui.ds.DsRingSlots
import mv.obitech.crundi.ui.ds.DsSplitButton
import mv.obitech.crundi.ui.ds.LocalDsEnabled
import mv.obitech.crundi.ui.ds.dsFocusRing
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/** The keys of the web's term-key buttons, as bytes for the PTY (termSendKey's keyMap). */
object TermKeyMap {
    fun bytes(key: String, appCursor: Boolean): String = when (key) {
        "Escape" -> TermKeys.ESC
        "Tab" -> TermKeys.TAB
        "shift+tab" -> TermKeys.SHIFT_TAB
        "ArrowUp" -> TermKeys.arrow('A', appCursor)
        "ArrowDown" -> TermKeys.arrow('B', appCursor)
        "ArrowRight" -> TermKeys.arrow('C', appCursor)
        "ArrowLeft" -> TermKeys.arrow('D', appCursor)
        "Home" -> if (appCursor) "\u001bOH" else "\u001b[H"
        "End" -> if (appCursor) "\u001bOF" else "\u001b[F"
        "Enter" -> TermKeys.ENTER
        "Space" -> " "
        else -> if (key.startsWith("ctrl+") && key.length == 6) TermKeys.ctrl(key[5]) else ""
    }
}

/** What the hold ring's slot `slot` (an index of DsRingSlots) sends: its key name through TermKeyMap. */
fun termRingBytes(slot: Int, appCursor: Boolean): String = TermKeyMap.bytes(DsRingSlots[slot].send, appCursor)

/**
 * What Send sends for the field's `text`: an empty Send is Enter; text goes
 * as a whole line, several lines as one bracketed paste when the program
 * asked for that (so the first newline does not run it).
 */
fun termSubmitBytes(text: String, bracketedPaste: Boolean): String = when {
    text.isEmpty() -> TermKeys.ENTER
    bracketedPaste && text.contains('\n') -> "\u001b[200~$text\u001b[201~\r"
    else -> text + TermKeys.ENTER
}

/**
 * Whether the key tray is open: one setting for the device, as the web's
 * crundi_term_keys, so opening it on one terminal opens it on every one.
 * Kept in SharedPreferences and held in one state while the app runs.
 */
object TermTrayPref {
    private const val FILE = "crundi.terminal"
    private const val KEY = "keys.open"
    private var held: MutableState<Boolean>? = null

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    /** The open state, read from the device's preferences the first time. */
    fun state(ctx: Context): MutableState<Boolean> = held ?: mutableStateOf(prefs(ctx).getBoolean(KEY, false)).also { held = it }

    fun set(ctx: Context, open: Boolean) {
        state(ctx).value = open
        prefs(ctx).edit().putBoolean(KEY, open).apply()
    }
}

/** A file going up from the foot's paperclip (the web's .term-upload). */
data class TermUpload(val name: String, val done: Long, val total: Long)

/** The field's text: Geist Mono 12 / 18, as the web's .shl-tin__text. */
private val FieldText = DsType.Body.copy(fontFamily = DsType.Mono, fontSize = 12.sp, lineHeight = 18.sp)

/** The field's least height (the web's min-height 20) and the room between it and the tools row. */
private val FieldMin = DsDimens.S5
private val FieldGap = DsDimens.S1

/**
 * A terminal's own input, at its panel's foot (the build spec's 3.7, the
 * web's .shl-tin), in the design system's look whatever theme is round it.
 * From the top: the key tray while it is open (`toolsOpen`, the 17 keys in
 * their three groups; `onKey` gets a key's name for TermKeyMap); the upload
 * progress row while a file goes up (name, bar, percent); then the composer:
 * the field ("Type to this terminal", Geist Mono 12, growing to
 * `maxFieldHeight` and then scrolling) over the tools row: Key tools (the
 * keyboard, lit while the tray is open), Attach (uploads to
 * crundi_attachments; while a file goes up it waits), and Send as the split
 * button's plain half. An empty Send is Enter (the caller's `onSend`).
 *
 * The phone's Enter key makes a new line in the field, as today; a hardware
 * keyboard's Ctrl Enter sends, as the web's default New line key (Shift
 * Enter) leaves it. `enabled = false` (the process ended) disables the whole
 * foot at 40%.
 *
 * Android always has the key tools (Q1: they follow the device, and Android
 * is a touch device at any width), so there is no "Ctrl Enter sends" hint.
 * On the phone (a window 640 or less) the foot is on --bg0, as the
 * frameless panel; in a framed panel on --bg1. A hairline on top either way.
 */
@Composable
fun TermInputBar(
    text: String,
    onText: (String) -> Unit,
    onSend: () -> Unit,
    onKey: (String) -> Unit,
    toolsOpen: Boolean,
    onTools: () -> Unit,
    onAttach: (() -> Unit)?,
    upload: TermUpload? = null,
    enabled: Boolean = true,
    maxFieldHeight: Dp = Dp.Unspecified,
    modifier: Modifier = Modifier,
) {
    DsTheme {
        val phone = dsPhone()
        Column(
            modifier
                .fillMaxWidth()
                .background(if (phone) DsColors.Bg0 else DsColors.Bg1)
                .drawBehind { drawLine(DsColors.Line, Offset(0f, DsDimens.Hairline.toPx() / 2), Offset(size.width, DsDimens.Hairline.toPx() / 2), DsDimens.Hairline.toPx()) }
                .padding(top = DsDimens.Hairline)
                .alpha(if (enabled) 1f else DsDimens.DisabledAlpha),
        ) {
            CompositionLocalProvider(LocalDsEnabled provides enabled) {
                // The tray sits in the foot's 8 as a --bg1 block of its own, 8 over the composer (the web's
                // .shl-tin__keys): on the phone's --bg0 foot it reads as a card, and each group takes rows of its own.
                if (toolsOpen) DsKeyTray(
                    onKey = { if (enabled) onKey(it) },
                    modifier = Modifier.padding(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S2),
                    padding = 0.dp,
                    groupRows = phone,
                )
                Column(
                    Modifier.padding(DsDimens.S2),
                    verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
                ) {
                    if (upload != null) UploadRow(upload)
                    TermField(
                        text, onText, onSend,
                        enabled = enabled,
                        maxHeight = maxFieldHeight,
                    ) {
                        DsIconButton("keyboard", "Key tools", onTools, on = toolsOpen, open = toolsOpen)
                        if (onAttach != null) DsIconButton("paperclip", "Attach a file (uploads to crundi_attachments)", onAttach, enabled = upload == null)
                        Spacer(Modifier.weight(1f))
                        DsSplitButton("send", "Send to terminal", onSend, mainWidth = DsDimens.TinSendW)
                    }
                }
            }
        }
    }
}

/** The upload progress row (the web's .term-upload): the name in 12 --t3, a 4 high bar twice its share, the percent in mono 12. */
@Composable
private fun UploadRow(u: TermUpload) {
    val f = if (u.total > 0) (u.done.toFloat() / u.total).coerceIn(0f, 1f) else 0f
    val pct = "${(f * 100).toInt()}%"
    Row(
        Modifier.fillMaxWidth().semantics(mergeDescendants = true) { contentDescription = "Uploading ${u.name}, $pct" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Text(u.name, style = DsType.Meta, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        Box(Modifier.weight(2f).height(DsDimens.S1).clip(DsDimens.ShapeKbd).background(DsColors.Bg3)) {
            Box(Modifier.fillMaxWidth(f).fillMaxHeight().background(DsColors.T2))
        }
        Text(pct, style = DsType.Meta.merge(DsType.Figures), textAlign = TextAlign.End, maxLines = 1, modifier = Modifier.widthIn(min = DsDimens.S8))
    }
}

/**
 * The composer box of a terminal's foot (DsComposerField's look, the web's
 * .shl-tin__box): radius 12 on --bg2 with a --line-2 hairline, padding 8 4 4
 * 12; the mono field on top, 4 above the tools row. The field grows with its
 * lines up to `maxHeight` (40% of the screen when not given), then scrolls.
 * In focus the box takes the focus outline.
 */
@Composable
private fun TermField(
    value: String,
    onValueChange: (String) -> Unit,
    onSend: () -> Unit,
    enabled: Boolean,
    maxHeight: Dp,
    bar: @Composable RowScope.() -> Unit,
) {
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    val screen = (LocalConfiguration.current.screenHeightDp * DsDimens.ComposerMaxShare).dp
    val tallest = (if (maxHeight.isSpecified) maxHeight else screen).coerceAtLeast(FieldMin)
    Column(
        Modifier
            .fillMaxWidth()
            .dsFocusRing(focused && enabled, DsDimens.ShapeComposer)
            .background(DsColors.Bg2, DsDimens.ShapeComposer)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeComposer)
            // The hairline lies outside the padding, as on the web.
            .padding(DsDimens.Hairline)
            .padding(start = DsDimens.S3, top = DsDimens.S2, end = DsDimens.S1, bottom = DsDimens.S1),
        verticalArrangement = Arrangement.spacedBy(FieldGap),
    ) {
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            enabled = enabled,
            textStyle = FieldText,
            cursorBrush = SolidColor(DsColors.T1),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, autoCorrectEnabled = true, imeAction = ImeAction.Default),
            keyboardActions = KeyboardActions.Default,
            interactionSource = src,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = FieldMin, max = tallest)
                // A hardware keyboard's Ctrl Enter sends; Enter alone is a new line.
                .onPreviewKeyEvent { e ->
                    if (e.type == KeyEventType.KeyDown && (e.key == Key.Enter || e.key == Key.NumPadEnter) && (e.isCtrlPressed || e.isMetaPressed)) {
                        if (enabled) onSend()
                        true
                    } else false
                }
                .semantics { contentDescription = "Type to this terminal" },
            decorationBox = { inner ->
                Box {
                    if (value.isEmpty()) Text("Type to this terminal", style = FieldText.copy(color = DsColors.T3), maxLines = 1)
                    inner()
                }
            },
        )
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.ComposerBarGap),
            content = bar,
        )
    }
}
