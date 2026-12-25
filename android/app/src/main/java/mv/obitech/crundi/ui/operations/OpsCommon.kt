package mv.obitech.crundi.ui.operations

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.repeatOnLifecycle
import java.util.Locale
import kotlin.math.abs
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsBreadcrumb
import mv.obitech.crundi.ui.ds.DsCrumb
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsScreenBar
import mv.obitech.crundi.ui.ds.dsPhone

/** Something fetched from the server: still coming, failed (in words fit to show), or here. */
sealed interface Load<out T> {
    data object Loading : Load<Nothing>
    data class Failed(val message: String) : Load<Nothing>
    data class Ready<T>(val value: T) : Load<T>

    val valueOrNull: T? get() = (this as? Ready<T>)?.value
}

/**
 * Fetch [fetch] when the keys change and whenever the returned reload is
 * called. A reload keeps the old value on screen while the new one comes
 * (no flash of the spinner); only the first fetch shows Loading.
 */
class Loader<T>(val state: MutableState<Load<T>>, private val tick: () -> Unit) {
    val value: Load<T> get() = state.value
    fun reload() = tick()
}

@Composable
fun <T> rememberLoad(vararg keys: Any?, what: String? = null, fetch: suspend () -> T): Loader<T> {
    val toast = rememberToast()
    val state = remember(*keys) { mutableStateOf<Load<T>>(Load.Loading) }
    var tick by remember(*keys) { mutableIntStateOf(0) }
    LaunchedEffect(tick, *keys) {
        state.value = try { Load.Ready(fetch()) } catch (e: ApiException) {
            if (state.value is Load.Ready) state.value.also { if (what != null) toast("Could not refresh $what: ${errorOrUnsupported(e)}") } else Load.Failed(errorOrUnsupported(e))
        }
    }
    return remember(state) { Loader(state) { tick++ } }
}

/**
 * Run [tick] every [everyMs] while this screen is composed (on screen) and
 * the app is started (in front), and never otherwise (spec 7c, 1.3: no poll
 * in the background). The first tick comes [everyMs] after the start, the
 * screen having just loaded; coming back to the app starts it again. The
 * keys restart it (a view switched). What a tick writes should be only what
 * differs ([rememberLoad]'s value and a plain state compare equal values).
 */
@Composable
fun PollWhileShown(everyMs: Long, vararg keys: Any?, tick: suspend () -> Unit) {
    val owner = androidx.lifecycle.compose.LocalLifecycleOwner.current
    val latest by androidx.compose.runtime.rememberUpdatedState(tick)
    LaunchedEffect(owner, everyMs, *keys) {
        owner.repeatOnLifecycle(androidx.lifecycle.Lifecycle.State.STARTED) {
            while (true) { delay(everyMs); latest() }
        }
    }
}

/**
 * Runs the actions a screen offers (start, stop, delete) and keeps the one
 * line to say about the last one: what failed, or what was done. The screen
 * shows [note] as a banner.
 */
class Actions(private val scope: CoroutineScope) {
    var note by mutableStateOf<Note?>(null)
    var busy by mutableStateOf<String?>(null)

    /** [info]: neither done nor failed, only worth knowing. [waits]: what it says is still to come; it stays until that is there. */
    data class Note(val text: String, val error: Boolean, val info: Boolean = false, val waits: Awaited? = null)

    /** Run [block]; [key] marks what is busy (a row's key) so its buttons can wait. */
    fun run(key: String = "", done: String? = null, after: () -> Unit = {}, block: suspend () -> Unit) {
        scope.launch {
            busy = key
            try {
                block()
                if (done != null) note = Note(done, false)
                after()
            } catch (e: ApiException) {
                note = Note(errorText(e), true)
            } finally {
                if (busy == key) busy = null
            }
        }
    }

    fun clear() { note = null }
}

@Composable
fun rememberActions(): Actions {
    val scope = rememberCoroutineScope()
    val a = remember(scope) { Actions(scope) }
    // A done-note goes by itself after a few seconds; an error, and one that waits for something, stays until closed.
    LaunchedEffect(a.note) { if (a.note?.error == false && a.note?.waits == null) { delay(4000); a.note = null } }
    return a
}

/** Formatting the way the desktop does it. */
object Fmt {
    /** 61235200 -> "58.4 MB" (the desktop's formatBytes: 1024 steps, one decimal under 100). */
    fun bytes(b: Long?): String {
        if (b == null || b < 0) return "\u2014"
        if (b < 1024) return "$b B"
        val units = listOf("KB", "MB", "GB", "TB")
        var v = b / 1024.0
        var i = 0
        while (v >= 1024 && i < units.size - 1) { v /= 1024; i++ }
        return if (v >= 100) "${v.toLong()} ${units[i]}" else String.format(Locale.US, "%.1f %s", v, units[i])
    }

    fun pct(p: Double?): String = if (p == null) "\u2014" else if (p >= 100) "${p.toInt()}%" else String.format(Locale.US, "%.1f%%", p)

    fun rate(perSec: Double?): String = if (perSec == null) "\u2014" else bytes(perSec.toLong()) + "/s"

    /** A span in words: "2h 14m", "3d 4h", "45s". */
    fun span(ms: Long): String {
        val s = abs(ms) / 1000
        val d = s / 86400; val h = (s % 86400) / 3600; val m = (s % 3600) / 60
        return when {
            d > 0 -> "${d}d ${h}h"
            h > 0 -> "${h}h ${m}m"
            m > 0 -> "${m}m"
            else -> "${s}s"
        }
    }

    /** "5m ago", "2h ago", "3d ago", or "just now". */
    fun ago(atMs: Long, now: Long = System.currentTimeMillis()): String {
        if (atMs <= 0) return "never"
        return mv.obitech.crundi.ui.ds.DsAgo.COMPACT.words(atMs, now)
    }

    /** ISO time to epoch ms, 0 if it does not parse. */
    fun iso(s: String?): Long = s?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() } ?: 0L

    /**
     * The web's CrundiDS.dateText in the phone's zone: "14:02" today, else "21 Oct, 14:02", with the year when it is
     * not this one ("21 Oct 2025, 14:02"); "-" for no time.
     */
    fun date(ms: Long, now: Long = System.currentTimeMillis(), zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): String {
        if (ms <= 0) return "-"
        val t = java.time.Instant.ofEpochMilli(ms).atZone(zone)
        val n = java.time.Instant.ofEpochMilli(now).atZone(zone)
        val pattern = when {
            t.toLocalDate() == n.toLocalDate() -> "HH:mm"
            t.year == n.year -> "d MMM, HH:mm"
            else -> "d MMM yyyy, HH:mm"
        }
        return java.time.format.DateTimeFormatter.ofPattern(pattern, Locale.ENGLISH).format(t)
    }
}

/**
 * The bar of a thing opened over its list (ruling 31): on the phone Back and its name; on a wide screen the way to it,
 * "[from] / [title]", the first step going back.
 */
@Composable
internal fun OpenedBar(from: String, title: String, onBack: () -> Unit, phone: Boolean = dsPhone(), actions: (@Composable RowScope.() -> Unit)? = null) =
    if (phone) DsPageBar(title, onBack = onBack, phone = true, actions = actions)
    else DsScreenBar(crumbs = { DsBreadcrumb(listOf(DsCrumb(from, onClick = onBack), DsCrumb(title)), Modifier.weight(1f, fill = false)) }, actions = actions)
