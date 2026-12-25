package mv.obitech.crundi.ui.workbench

import android.widget.Toast
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow

/**
 * What can take a drop, which decides the text it gets. [Parked] is a pane that runs nothing (parked, or a chat
 * asleep): it refuses every drop, with no hovered look, and says to resume it first (the web's wbDropTargetAt
 * kind 'parked'), so the held thing stays where it was.
 */
enum class DropKind { Chat, Terminal, Notes, Parked }

/**
 * Something dragged out of one pane to drop into another, as the web's drag
 * from Files, Git, Kanban, the mind map or Media onto a chat, a terminal or a
 * notes page. The held thing is a kind and a value ("file", "/a/b.js"); each
 * target turns that into its own text (see [textFor]). While a drag is on,
 * the workbench draws the held item over every pane and slides to the next
 * column when the finger rests at the screen's edge.
 */
object PaneDrop {
    /** A target's place on screen (window coordinates) and what it is. */
    data class Target(val kind: DropKind, val bounds: Rect)
    /** One drop: the target's key, the text for it, and where the finger let go. */
    data class Insert(val key: String, val text: String, val at: Offset)

    private var kind by mutableStateOf("")
    private var value by mutableStateOf<String?>(null)

    /** The labelled reference ("[File Path: /a/b.js]") while something is held, else null. */
    val text: String? get() = value?.let { formatRef(kind, it) }
    /** What the held item shows. */
    var label by mutableStateOf(""); private set
    /** Where the finger is, in window coordinates. */
    var finger by mutableStateOf(Offset.Zero)
    /**
     * A source that draws its own held item (a Kanban card, an idea) inside
     * its own pane sets that pane's area here, so the workbench's label stays
     * out of the way until the finger leaves it.
     */
    var ownGhost by mutableStateOf<Rect?>(null)
    /** Everything that takes a drop, by key ("chat:<id>", "term:<id>", "notes:<pane>"). */
    val targets = mutableStateMapOf<String, Target>()
    private val _inserts = MutableSharedFlow<Insert>(extraBufferCapacity = 8)
    /** Each drop, for the target with that key to take. */
    val inserts: SharedFlow<Insert> = _inserts
    private val _refusals = MutableSharedFlow<String>(extraBufferCapacity = 4)
    /** What a refused drop says, for the workbench to toast ([paneDropKeeper]). */
    val refusals: SharedFlow<String> = _refusals
    /** The web's insertRefToTarget words for a drop on a parked pane. */
    const val PARKED_REFUSAL = "Resume this pane first, then drop it in"

    // The web's DRAG_LABELS: the agent is told what kind of thing it got.
    private val LABELS = mapOf(
        "file" to "File Path", "folder" to "Folder Path",
        "kanban-task" to "Kanban Task ID", "kanban-subtask" to "Kanban Subtask ID",
        "mindmap" to "Mindmap Idea ID", "media" to "Media Path",
    )
    fun formatRef(kind: String, value: String): String = LABELS[kind]?.let { "[$it: $value]" } ?: value

    /** The text a target of [target] kind gets: a note takes a path as a plain path, everything else the labelled reference. */
    fun textFor(target: DropKind): String? {
        val v = value ?: return null
        if (target == DropKind.Parked) return null
        return if (target == DropKind.Notes && kind in setOf("file", "folder", "media")) v else formatRef(kind, v)
    }

    fun start(kind: String, value: String, label: String, at: Offset) { this.kind = kind; this.value = value; this.label = label; finger = at }
    /** The key of the target under the finger, while something is held. */
    fun target(): String? = if (value == null) null else targets.entries.firstOrNull { it.value.bounds.contains(finger) }?.key
    /** Whether the target [key] is under the finger and would take the drop (a parked pane never looks armed). */
    fun hovered(key: String): Boolean = value != null && target() == key && targets[key]?.kind != DropKind.Parked
    /**
     * Let go: true if a target under the finger had it, so the source leaves its own drop alone. A parked pane
     * refuses it (the toast says to resume first) and nothing is inserted; that is still true, as on the web the
     * dragged thing then stays where it was.
     */
    fun drop(): Boolean {
        val t = target()
        val on = t?.let { targets[it] }
        val x = on?.let { textFor(it.kind) }
        value = null; ownGhost = null; kept = false
        if (on?.kind == DropKind.Parked) { _refusals.tryEmit(PARKED_REFUSAL); return true }
        if (t != null && x != null) { _inserts.tryEmit(Insert(t, x, finger)); return true }
        return false
    }

    /**
     * Ends the hold, unless the finger is still down on the workbench: then the source only lost its own touch
     * (its pane left the screen when resting on a chip showed another panel, Issue 13), and the workbench keeps
     * the hold ([paneDropKeeper]): the item stays under the finger and lands where it is let go.
     */
    fun cancel() {
        if (value != null && down) { kept = true; ownGhost = null; return }
        value = null; ownGhost = null; kept = false
    }

    // Whether a finger is down on the workbench, and whether the workbench has taken over the hold from its
    // source. Plain fields, set from touches and never drawn.
    internal var down = false
    internal var kept = false

    /**
     * The workbench's view of every touch, before any pane sees it (window coordinates; null when no finger is
     * down). [cancelled]: the touch was taken away by the system (a call, the app going to the background, a
     * gesture-nav takeover), not lifted: a kept hold then ends with nothing inserted.
     */
    internal fun touch(at: Offset?, cancelled: Boolean = false) {
        down = at != null
        if (!kept) return
        if (value == null) { kept = false; return }
        when {
            at != null -> finger = at
            cancelled -> abandon()
            else -> drop()
        }
    }

    /** Ends a hold the workbench kept, with nothing inserted (a system cancel, or the app paused). */
    internal fun abandon() {
        if (!kept) return
        value = null; ownGhost = null; kept = false
    }
}

/**
 * This composable takes drops under [key]: its area is kept in [PaneDrop.targets]
 * while it is on screen. Read [PaneDrop.hovered] to light it up and collect
 * [PaneDrop.inserts] for the text.
 */
fun Modifier.paneDropTarget(key: String, kind: DropKind): Modifier = composed {
    DisposableEffect(key) { onDispose { PaneDrop.targets.remove(key) } }
    // The kind may change in place (a chat falling asleep refuses drops) without the target moving.
    SideEffect { PaneDrop.targets[key]?.let { if (it.kind != kind) PaneDrop.targets[key] = it.copy(kind = kind) } }
    Modifier.onGloballyPositioned { PaneDrop.targets[key] = PaneDrop.Target(kind, it.boundsInWindow()) }
}

/**
 * On the workbench's root: watches every touch (never taking one) so a hold whose source pane leaves the screen
 * mid-drag lives on ([PaneDrop.cancel]): the finger keeps carrying it and letting go drops it where it is. A system
 * cancel or the app pausing ends a kept hold with nothing inserted. It also toasts a refused drop
 * ([PaneDrop.refusals]).
 */
fun Modifier.paneDropKeeper(): Modifier = composed {
    var coords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    val ctx = LocalContext.current
    LaunchedEffect(Unit) {
        PaneDrop.refusals.collect { Toast.makeText(ctx.applicationContext, it, Toast.LENGTH_LONG).show() }
    }
    val life = LocalLifecycleOwner.current
    DisposableEffect(life) {
        val watch = LifecycleEventObserver { _, ev -> if (ev == Lifecycle.Event.ON_PAUSE) { PaneDrop.down = false; PaneDrop.abandon() } }
        life.lifecycle.addObserver(watch)
        onDispose { life.lifecycle.removeObserver(watch) }
    }
    Modifier.onGloballyPositioned { coords = it }.pointerInput(Unit) {
        try {
            awaitPointerEventScope {
                while (true) {
                    // The first pass, from the root down: the workbench knows a finger is up before the source does.
                    val e = awaitPointerEvent(PointerEventPass.Initial)
                    val p = e.changes.firstOrNull { it.pressed }?.position
                    // A real lift reaches the root's first pass unconsumed; Compose's synthetic cancel (the window's
                    // ACTION_CANCEL) comes with every change already up and consumed.
                    val cancelled = p == null && e.changes.any { it.previousPressed && !it.pressed && it.isConsumed }
                    PaneDrop.touch(p?.let { at -> coords?.takeIf { it.isAttached }?.localToWindow(at) ?: at }, cancelled)
                }
            }
        } finally { PaneDrop.down = false }
    }
}

/**
 * Hold this and drag it to a chat, terminal or notes page in another pane to
 * drop a reference to it there ([kind] and [value] as the web's data-drag-kind
 * and data-drag-ref). Only inside a workbench pane, where there is somewhere
 * to drop it; elsewhere the hold stays whatever it was. Held and let go
 * without moving runs [onHold], so a row's hold menu still works.
 */
fun Modifier.paneDragSource(kind: String, value: String, label: String, onHold: (() -> Unit)? = null): Modifier = composed {
    if (LocalPane.current == null || value.isEmpty()) return@composed Modifier
    val now by rememberUpdatedState(Triple(kind, value, label))
    val hold by rememberUpdatedState(onHold)
    var coords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var moved by remember { mutableStateOf(false) }
    fun win(p: Offset) = coords?.takeIf { it.isAttached }?.localToWindow(p) ?: p
    Modifier.onGloballyPositioned { coords = it }.pointerInput(Unit) {
        detectDragGesturesAfterLongPress(
            onDragStart = { at -> moved = false; PaneDrop.start(now.first, now.second, now.third, win(at)) },
            onDrag = { c, d -> c.consume(); if (d.getDistance() > 0f) moved = true; PaneDrop.finger = win(c.position) },
            onDragEnd = { if (moved) PaneDrop.drop() else { PaneDrop.cancel(); hold?.invoke() } },
            onDragCancel = { PaneDrop.cancel() },
        )
    }
}
