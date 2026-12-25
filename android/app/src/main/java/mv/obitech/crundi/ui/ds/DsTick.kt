package mv.obitech.crundi.ui.ds

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalInspectionMode
import kotlinx.coroutines.delay

/**
 * The one second tick every live timer reads (D10, the web's single 1 s tick): the run's
 * Time tile, a tree row's timer, an Out now timer, the chat header's working timer. The first
 * live reader drives it, on the second; the others only read it, so twenty timers on a screen
 * are one loop, not twenty. When the last reader leaves (nothing live is drawn) nothing runs,
 * and in pictures (inspection mode) or while [live] is false a reader stands still.
 */
internal object DsTick {
    val at = mutableLongStateOf(0L)
    val readers = mutableStateListOf<Any>()
}

/** The clock at a second's grain while [live] (the shared tick), else still. [now] is the clock (tests give their own). */
@Composable
fun rememberDsNow(live: Boolean, now: () -> Long = System::currentTimeMillis): Long {
    val first = remember(live) { now() }
    if (!live || LocalInspectionMode.current) return first
    // The first reader of a fresh tick sets it, so a reader never shows another screen's (or test's) stale second.
    val me = remember { if (DsTick.readers.isEmpty()) DsTick.at.longValue = first; Any() }
    DisposableEffect(me) { DsTick.readers.add(me); onDispose { DsTick.readers.remove(me) } }
    if (DsTick.readers.firstOrNull() === me) LaunchedEffect(me) {
        while (true) {
            val n = now()
            DsTick.at.longValue = n
            delay(1000L - n % 1000L)
        }
    }
    val t = DsTick.at.longValue
    return if (t == 0L) first else t
}
