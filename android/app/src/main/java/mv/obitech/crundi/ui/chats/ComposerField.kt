package mv.obitech.crundi.ui.chats

import android.net.Uri
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.isMetaPressed
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import mv.obitech.crundi.ui.ds.DsComposerField

/**
 * What a key does in the chat's box (3.3.2): with Enter sending, Enter
 * sends and Shift Enter is a new line; Ctrl (or ⌘) Enter always sends. Up in
 * an empty box takes back what is queued.
 */
object ComposerKeys {
    enum class Does { Send, Recall, Nothing }

    fun of(key: Key, down: Boolean, ctrl: Boolean, shift: Boolean, enterSends: Boolean, empty: Boolean, canRecall: Boolean): Does = when {
        !down -> Does.Nothing
        (key == Key.Enter || key == Key.NumPadEnter) && ctrl -> Does.Send
        (key == Key.Enter || key == Key.NumPadEnter) && enterSends && !shift -> Does.Send
        key == Key.DirectionUp && empty && canRecall -> Does.Recall
        else -> Does.Nothing
    }
}

/**
 * The chat's message box: the design system's composer (DsComposerField
 * over a text state, so the keyboard offers pictures and a pasted one comes
 * to [onImages] to upload as an attachment), its tools row ([bar]) under it.
 * [enterSends]: the keyboard's action key is Send (else a new line; Ctrl
 * Enter sends from a keyboard). While recording, [recorder] stands in the
 * text's place (DsComposerField's inPlace): the box and its bar stay as
 * they are.
 */
@Composable
fun ComposerField(
    draft: String,
    onDraft: (String) -> Unit,
    placeholder: String,
    enabled: Boolean,
    enterSends: Boolean,
    onSend: () -> Unit,
    onImages: (List<Uri>) -> Unit,
    modifier: Modifier = Modifier,
    /** Up in an empty box: the queued message back (null: nothing queued). */
    onRecall: (() -> Unit)? = null,
    recorder: (@Composable () -> Unit)? = null,
    bar: @Composable RowScope.() -> Unit = {},
) {
    val state = rememberTextFieldState(draft)
    val latestDraft by rememberUpdatedState(draft)
    val latestOnDraft by rememberUpdatedState(onDraft)
    // The draft is the screen's; keep the two in step both ways.
    LaunchedEffect(draft) { if (state.text.toString() != draft) state.setTextAndPlaceCursorAtEnd(draft) }
    LaunchedEffect(state) {
        snapshotFlow { state.text.toString() }.collect { t -> if (t != latestDraft) latestOnDraft(t) }
    }
    val send by rememberUpdatedState(onSend)
    val recall by rememberUpdatedState(onRecall)
    val sends by rememberUpdatedState(enterSends)
    val keys = Modifier.onPreviewKeyEvent { e: KeyEvent ->
        when (ComposerKeys.of(e.key, e.type == KeyEventType.KeyDown, e.isCtrlPressed || e.isMetaPressed, e.isShiftPressed, sends, state.text.isEmpty(), recall != null)) {
            ComposerKeys.Does.Send -> { send(); true }
            ComposerKeys.Does.Recall -> { recall?.invoke(); true }
            ComposerKeys.Does.Nothing -> false
        }
    }
    val options = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = if (enterSends) ImeAction.Send else ImeAction.Default)
    DsComposerField(
        state = state,
        modifier = modifier.then(keys),
        placeholder = placeholder,
        enabled = enabled,
        keyboardOptions = options,
        onKeyboardAction = { if (sends) send() },
        onImages = onImages,
        inPlace = recorder,
        bar = bar,
    )
}
