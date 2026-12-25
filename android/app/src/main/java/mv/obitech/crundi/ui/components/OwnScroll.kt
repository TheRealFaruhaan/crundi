package mv.obitech.crundi.ui.components

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput

/**
 * What a gesture that starts in a box scrolling on its own tells the list
 * around it (the chat's pull up, issue 4a): that this gesture is the box's.
 */
fun interface OwnScrollGuard {
    /** A finger went down inside such a box: the gesture is the box's. */
    fun blockGesture()
}

/** The guard of the list these boxes stand in; null where nothing listens (outside the chat log). */
val LocalOwnScrollGuard = staticCompositionLocalOf<OwnScrollGuard?> { null }

/**
 * A box that scrolls on its own, by its kind (a code block, a permission's
 * command, a tool's output; issue 4a, UAT ruling (c)): a gesture that starts
 * in it is never the list's pull, whether or not the box overflows. Watches
 * only (the initial pass, nothing consumed). Nothing where no guard listens.
 */
fun Modifier.ownScrollBox(): Modifier = composed {
    val guard = LocalOwnScrollGuard.current
    if (guard == null) this else this.pointerInput(guard) {
        awaitEachGesture {
            awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            guard.blockGesture()
        }
    }
}
