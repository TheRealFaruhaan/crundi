package mv.obitech.crundi.ui.chats

import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.Velocity
import mv.obitech.crundi.ui.components.OwnScrollGuard
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.theme.DsDimens

/**
 * Pull up for a side question (build spec 3, 3.10; P11): with the log at its
 * end, a finger dragging up past the last message pulls a ring under it
 * ([progress], 0 to 1 over [thresholdPx], drawn by DsPullHint). The ring
 * filling gives one light tick ([onFull]); let go past it, [onAsk] opens the
 * side-question sheet; let go short, it springs back in 120 ms (at once
 * under reduced motion). Only a drag (the user's own scroll) pulls, never a
 * fling's run-on; only while [enabled] (a server with chat-aside) and the
 * log cannot scroll further ([atEnd]). Nothing moves unless a finger does.
 */
class ChatPullUp(
    private val thresholdPx: Float,
    private val atEnd: () -> Boolean,
    private val enabled: () -> Boolean,
    private val onFull: () -> Unit,
    private val onAsk: () -> Unit,
    private val still: () -> Boolean = { false },
    private val sidewaysSlopPx: Float = 8f,
) : NestedScrollConnection, OwnScrollGuard {
    /** How far it is pulled, in px. */
    var pulled by mutableFloatStateOf(0f)
        private set

    /** The ring's fill: 0 to 1. */
    val progress: Float get() = if (thresholdPx <= 0f) 0f else (pulled / thresholdPx).coerceIn(0f, 1f)

    // This gesture (issue 4a): set by [chatPullWatch] and ownScrollBox (ui.components) on the finger's down, before any scroll.
    private var blocked = false
    private var sideways = false

    /** A finger went down on the log: a new gesture, free to pull. */
    fun gestureStart() { blocked = false; sideways = false }

    /** The finger went down inside a box that scrolls on its own (a code block, a command, a tool's output): no pull this gesture. */
    override fun blockGesture() { blocked = true }

    /**
     * Where the finger is from its down: a pan past the dead zone (8, as the
     * web's) and at least as much across as up never starts the pull.
     */
    fun gestureMove(dx: Float, dy: Float) {
        val across = kotlin.math.abs(dx)
        sideways = across > sidewaysSlopPx && across >= kotlin.math.abs(dy)
    }

    private fun pullTo(v: Float) {
        val was = pulled
        pulled = v.coerceAtLeast(0f)
        if (was < thresholdPx && pulled >= thresholdPx) onFull()
    }

    override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
        // The finger going back down first gives back what was pulled.
        if (pulled > 0f && available.y > 0f && source == NestedScrollSource.UserInput) {
            val take = minOf(available.y, pulled)
            pullTo(pulled - take)
            return Offset(0f, take)
        }
        return Offset.Zero
    }

    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
        // Up past the end (the list has nothing left to give): the pull takes it.
        if (source == NestedScrollSource.UserInput && available.y < 0f && enabled() && atEnd() && (pulled > 0f || !(blocked || sideways))) {
            pullTo(pulled - available.y)
            return Offset(0f, available.y)
        }
        return Offset.Zero
    }

    override suspend fun onPreFling(available: Velocity): Velocity {
        if (pulled <= 0f) return Velocity.Zero
        release()
        return available
    }

    /** The finger let go: ask past the threshold, then back to nothing. */
    suspend fun release() {
        if (pulled >= thresholdPx) onAsk()
        if (still()) pulled = 0f
        else animate(pulled, 0f, animationSpec = tween(SPRING_MS)) { v, _ -> pulled = v }
    }

    companion object {
        /** The spring back (--t-fast). */
        const val SPRING_MS = 120
    }
}

/**
 * On the log (issue 4a): each finger's down starts a fresh gesture, and its
 * run from the down says whether it is a sideways pan. Watches only (the
 * initial pass, nothing consumed), so the list scrolls as before.
 */
internal fun Modifier.chatPullWatch(pull: ChatPullUp): Modifier = pointerInput(pull) {
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        pull.gestureStart()
        var dx = 0f
        var dy = 0f
        while (true) {
            val ev = awaitPointerEvent(PointerEventPass.Initial)
            val ch = ev.changes.firstOrNull { it.id == down.id } ?: break
            dx += ch.position.x - ch.previousPosition.x
            dy += ch.position.y - ch.previousPosition.y
            pull.gestureMove(dx, dy)
            if (!ch.pressed) break
        }
    }
}

/** A still ring for pictures: the hint drawn where the chat draws it, at this fill. Null in the app. */
internal val LocalChatPullPreview = staticCompositionLocalOf<Float?> { null }

/**
 * The log's pull up (3.10), put on the log's list as a nested scroll
 * connection: [enabled] with chat-aside, [onAsk] opens the side-question
 * sheet. What a drag up has left after the list took its share is there
 * only when the list is at its end, so that is the end it needs.
 */
@Composable
internal fun rememberChatPullUp(enabled: Boolean, onAsk: () -> Unit): ChatPullUp {
    val density = LocalDensity.current
    val threshold = with(density) { DsDimens.PullThreshold.toPx() }
    val slop = with(density) { DsDimens.PullSidewaysSlop.toPx() }
    val haptic = LocalHapticFeedback.current
    val on by rememberUpdatedState(enabled)
    val ask by rememberUpdatedState(onAsk)
    val still = motionStill()
    val stillNow by rememberUpdatedState(still)
    return remember(threshold, slop) {
        ChatPullUp(
            threshold,
            atEnd = { true },
            enabled = { on },
            onFull = { haptic.performHapticFeedback(HapticFeedbackType.TextHandleMove) },
            onAsk = { ask() },
            still = { stillNow },
            sidewaysSlopPx = slop,
        )
    }
}
