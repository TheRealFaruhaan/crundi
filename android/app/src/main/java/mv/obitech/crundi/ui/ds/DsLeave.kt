package mv.obitech.crundi.ui.ds

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf

/**
 * A form's typed words are not thrown away unasked (ruling 34; the web's CrundiDS.form): with three fields changed, or
 * any field changed in a form of five or more, Back, a press outside, dragging the sheet down and Cancel ask "Leave this
 * page?" first. A form of two fields just closes. While the server is answering ([busy]) nothing asks: the form's own
 * guard decides, as before.
 */
@Immutable
data class DsLeave(val fields: Int, val changed: Int, val busy: Boolean = false) {
    val asks: Boolean get() = !busy && changed > 0 && (changed >= 3 || fields >= 5)

    companion object {
        /** From each field's value at the start and now: `DsLeave.of(busy, was.title to title, was.notes to notes)`. */
        fun of(busy: Boolean, vararg startAndNow: Pair<Any?, Any?>) = of(busy, startAndNow.asList())

        /** The same for a form whose fields come and go (a select shown only when there is a choice). */
        fun of(busy: Boolean, startAndNow: List<Pair<Any?, Any?>>) = DsLeave(startAndNow.size, startAndNow.count { it.first != it.second }, busy)
    }
}

/** The one question for leaving with something not saved (ruling 28), on every page and form of both clients. */
val DsLeaveAsk = DsAskSpec("Leave this page?", body = "What you changed here is not saved.", confirm = "Leave", danger = true, cancel = "Stay")

/**
 * A dialog's or a form sheet's guard: [close] is what Back, a press outside, a drag, the x and a form's Cancel do. It
 * asks first when the form's [DsLeave] (the dialog's own, or what the form reports with [DsFormLeave]) says so.
 */
@Stable
class DsLeaveGuard internal constructor() {
    internal var given: DsLeave? = null
    internal var reported by mutableStateOf<DsLeave?>(null)
    internal var asking by mutableStateOf(false)
    internal var dismiss: () -> Unit = {}
    /** The form would ask now. */
    val holds: Boolean get() = (given ?: reported)?.asks == true
    val close: () -> Unit = { if (holds) asking = true else dismiss() }
}

internal val LocalDsLeave = staticCompositionLocalOf<DsLeaveGuard?> { null }

@Composable
internal fun rememberDsLeaveGuard(leave: DsLeave?, onDismiss: () -> Unit): DsLeaveGuard {
    val guard = remember { DsLeaveGuard() }
    val dismiss by rememberUpdatedState(onDismiss)
    guard.given = leave
    guard.dismiss = { dismiss() }
    return guard
}

/** The question itself, over the form, while it is asked. */
@Composable
internal fun DsLeaveQuestion(guard: DsLeaveGuard) {
    if (guard.asking) DsAsk(DsLeaveAsk, onOk = { guard.asking = false; guard.dismiss() }, onCancel = { guard.asking = false })
}

/** A form inside a DsDialog or a form sheet says how many fields it has and how many changed (its state is its own). */
@Composable
fun DsFormLeave(leave: DsLeave) {
    val guard = LocalDsLeave.current ?: return
    SideEffect { guard.reported = leave }
    DisposableEffect(guard) { onDispose { guard.reported = null } }
}

/** A form's Cancel: through its dialog's guard (it may ask first), or [onCancel] where it stands alone. */
@Composable
fun dsFormCancel(onCancel: () -> Unit): () -> Unit {
    val guard = LocalDsLeave.current ?: return onCancel
    return guard.close
}
