package mv.obitech.crundi.ui.widgets.native

import androidx.compose.runtime.MutableState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.mutableStateOf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject

/*
 * Saving what the person enters (build spec 6, 4.5 and O11). A field's save shows nothing unless it takes over
 * 400 ms ("Saving…"); after such a wait "Saved" stays until the next edit or 3 s (one delay, one change). A
 * failed save is the field's error line, "Not saved: <reason>", with Retry; the field keeps its value. The last
 * write wins; a field being edited keeps its own text until its own save. Nothing here draws: each is one State
 * a field's label line reads, changed a handful of times per save.
 */

sealed interface SaveStatus {
    data object Idle : SaveStatus
    data object Saving : SaveStatus
    data object Saved : SaveStatus
    data class Failed(val reason: String) : SaveStatus
}

object SaveTiming {
    const val SHOW_SAVING_MS = 400L
    const val SAVED_FOR_MS = 3000L
    const val TEXT_IDLE_MS = 800L
}

/** One field's save, run in [scope]; [clock] is the scope's time (a test's virtual time). */
@Stable
class FieldSave(private val scope: CoroutineScope, private val clock: () -> Long) {
    val status: MutableState<SaveStatus> = mutableStateOf(SaveStatus.Idle)
    private var job: Job? = null
    private var last: (suspend () -> String?)? = null

    /** Runs [write] (it returns the failure's words, or null when saved), showing the states its time calls for. */
    fun save(write: suspend () -> String?) {
        last = write
        job?.cancel()
        job = scope.launch {
            val t0 = clock()
            val slow = launch { delay(SaveTiming.SHOW_SAVING_MS); status.value = SaveStatus.Saving }
            val err = try { write() } catch (e: CancellationException) { throw e } catch (e: Exception) { NativeWords.why(e) }
            slow.cancel()
            when {
                err != null -> status.value = SaveStatus.Failed(err)
                clock() - t0 >= SaveTiming.SHOW_SAVING_MS -> {
                    status.value = SaveStatus.Saved
                    delay(SaveTiming.SAVED_FOR_MS)
                    if (status.value == SaveStatus.Saved) status.value = SaveStatus.Idle
                }
                else -> status.value = SaveStatus.Idle
            }
        }
    }

    /** Retry after a failure: the same write again. */
    fun retry() { last?.let(::save) }

    /** The person edited the field: "Saved" goes, a failure stays until the next save. */
    fun edited() { if (status.value == SaveStatus.Saved) status.value = SaveStatus.Idle }
}

/** The words a field's label line shows for its save, or null for nothing. */
fun saveWords(s: SaveStatus): String? = when (s) {
    SaveStatus.Saving -> NativeWords.SAVING
    SaveStatus.Saved -> NativeWords.SAVED
    else -> null
}

/** A failed save's error line. */
fun saveFailedWords(reason: String) = NativeWords.notSaved(reason)

/**
 * The text a bound text field shows: its own while it has focus and keys not yet saved (its own save then
 * wins); else the store's, so a value saved elsewhere replaces what it shows (the last write wins). A field the
 * person only stands in changes once he leaves it ([standing]: the store's value came from elsewhere), and what he
 * wrote stays as he wrote it while the store holds that very value ([same]: "1," or "1,000" for a number).
 */
fun shownText(stored: String, own: String, focused: Boolean, dirty: Boolean, standing: Boolean = false, same: Boolean = false): String =
    if ((focused && (dirty || standing)) || (same && !dirty)) own else stored

/** Sets [value] at [rest] (keys below the top store key) inside [base], making objects on the way. */
fun setIn(base: JsonElement?, rest: List<String>, value: JsonElement?): JsonElement? {
    if (rest.isEmpty()) return value
    val o = (base as? JsonObject) ?: JsonObject(emptyMap())
    val k = rest.first()
    val next = setIn(o[k], rest.drop(1), value)
    return JsonObject(if (next == null) o - k else o + (k to next))
}

/** A bind path's root ("store" or "state"), its top key and the keys under it; null when it is not a bind. */
fun splitBind(path: String): Triple<String, String, List<String>>? {
    val parts = NativeBind.parsePath(path)?.map { it.toString() } ?: return null
    if (parts.size < 2 || parts[0] !in setOf("store", "state")) return null
    return Triple(parts[0], parts[1], parts.drop(2))
}

internal fun JsonElement?.orNull(): JsonElement? = if (this == null || this == JsonNull) null else this
