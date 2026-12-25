package mv.obitech.crundi.voice

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import mv.obitech.crundi.ui.shell.DotState
import mv.obitech.crundi.ui.shell.FactoryMark
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.shell.RobotHead
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** A project as a cell of Cru's field: its two letters and its status dot (phase 2 Q4). */
data class Cell(val name: String, val kind: CellKind, val service: Boolean? = null) {
    /** Two letters: the first of each of its first two words ("auto-trader" AT), else its first two ("crundi" CR). */
    val letters: String get() = CruCells.letters(name)
}

/** A cell's state, and its dot's colour (phase 2 Q4): needs input and waiting --warn, working and running --ok, failed --bad, idle none. */
enum class CellKind(val dot: Color?) {
    Working(DsColors.Ok), Waiting(DsColors.Warn), Needs(DsColors.Warn),
    Error(DsColors.Bad), Running(DsColors.Ok), Idle(null);

    val active: Boolean get() = this == Working || this == Waiting || this == Needs
}

/** The live project list as cells: the busy ones first, at most [max]. */
fun cellsOf(projects: List<ProjectSummary>, max: Int = 12): List<Cell> {
    val cells = projects.map { p ->
        val kind = when {
            p.state == DotState.NeedsInput || p.factory == FactoryMark.Needs -> CellKind.Needs
            p.state == DotState.Working -> CellKind.Working
            p.state == DotState.Waiting -> CellKind.Waiting
            p.state == DotState.Error -> CellKind.Error
            p.liveService || p.state == DotState.Running || p.factory == FactoryMark.Running -> CellKind.Running
            else -> CellKind.Idle
        }
        Cell(p.name, kind, if (p.hasService) p.liveService else null)
    }
    if (cells.size <= max) return cells
    val rank = { c: Cell -> when (c.kind) { CellKind.Needs, CellKind.Working, CellKind.Waiting -> 0; CellKind.Error -> 1; CellKind.Running -> 2; CellKind.Idle -> 3 } }
    val keep = cells.withIndex().sortedBy { rank(it.value) }.take(max).map { it.index }.toSet()
    return cells.filterIndexed { i, _ -> i in keep }
}

/** The cells' pure rules (CruAtRestTest). */
object CruCells {
    fun letters(name: String): String {
        val words = name.split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }
        val two = when {
            words.size >= 2 -> "" + words[0][0] + words[1][0]
            words.size == 1 -> words[0].take(2)
            else -> name.take(2)
        }
        return two.uppercase()
    }

    /**
     * Where cell [i] of [n] sits. A field tall enough for the orbit (the voice view): as the web's layoutCells,
     * on a circle just outside the contour rings (about 150 out), half a step on from 12 o'clock, clockwise. A
     * short field (the chat view's 160, F32): on the left and right arcs only, out at the field's sides, so no
     * cell sits over or under the disc and every cell and its dot stays inside the field. Still. [w], [h] and
     * [unit] (a dp) in pixels.
     */
    fun place(i: Int, n: Int, w: Float, h: Float, unit: Float): Offset {
        val disc = DISC_R * unit
        val outer = disc + 6f * unit + (CONTOURS - 1) * ringGap(w, h, unit) + 16f * unit
        val ry = h / 2f - 16f * unit
        if (ry < outer) {
            // Right side first (ceil half), top to bottom; then the left, top to bottom; within 50 degrees of level.
            val right = (n + 1) / 2
            val side = if (i < right) 1 else -1
            val k = if (i < right) i else i - right
            val m = if (i < right) right else n - right
            val t = if (m <= 1) 0.0 else -1.0 + 2.0 * k / (m - 1)
            val a = t * 50.0 * PI / 180.0
            val rx = max(disc + 30f * unit, w / 2f - 26f * unit)
            return Offset(w / 2f + side * (cos(a) * rx).toFloat(), h / 2f + (sin(a) * max(0f, ry)).toFloat())
        }
        val rx = max(disc + 30f * unit, min(w / 2f - 26f * unit, outer))
        val r = max(disc + 16f * unit, min(ry, outer))
        val a = -PI / 2 + (i + 0.5) / max(1, n) * PI * 2
        return Offset(w / 2f + (cos(a) * rx).toFloat(), h / 2f + (sin(a) * r).toFloat())
    }

    /** The contour rings' spacing, as the web's ringGap: the room past the disc over 12, 1.5 to 7. */
    fun ringGap(w: Float, h: Float, unit: Float): Float {
        val room = max(8f * unit, min(w, h) / 2f - DISC_R * unit - 10f * unit)
        return (room / CONTOURS).coerceIn(1.5f * unit, 7f * unit)
    }
}

/**
 * The one gate through which Cru draws over time (docs/build/redesign-5.md 1.3, D10), its pure rules.
 *
 * [shown] is the level drawn (eased toward [shownLevel] of the live level), [amp] the contour rings' drawn
 * amplitude (eased toward [shown]; while Thinking a small floor so the slow spin shows), [spin] their turn.
 * [moving] is true only while something moves: a level above 0, the rings still settling (more than 0.5%
 * from their target), or Thinking. Under reduced motion ([still]) nothing moves.
 */
class CruMotion {
    var shown = 0f; private set
    var amp = 0f; private set
    var spin = 0f; private set
    /** Seconds of motion so far: the rings' shapes drift with it while they move. */
    var t = 0f; private set
    private var last = 0L

    fun target(raw: Float, thinking: Boolean, still: Boolean): Float = when {
        still -> 0f
        thinking -> max(THINK_AMP, shownLevel(raw))
        else -> shownLevel(raw)
    }

    /** One frame at [nanos]. */
    fun step(nanos: Long, raw: Float, thinking: Boolean, still: Boolean) {
        val dt = if (last == 0L) 1f / 60f else ((nanos - last) / 1e9f).coerceIn(0.001f, 0.05f)
        last = nanos
        val goal = target(raw, thinking, still)
        shown += (goal - shown) * (if (goal > shown) 0.45f else 0.15f)
        if (abs(goal - shown) < SETTLE) shown = goal
        amp += (shown - amp) * 0.25f
        // Within the settle line of a still goal the loop stops: land exactly on it, so the last frame is the resting one.
        if (abs(shown - amp) < SETTLE || (shown == goal && abs(amp - goal) <= SETTLE_TARGET)) amp = shown
        if (thinking && !still) spin = (spin + dt * SPIN_DEG_PER_S) % 360f
        if (amp > 0f) t += dt
    }

    /** The loop went quiet (stopped, hidden): the next frame starts afresh. */
    fun rest() { last = 0L }

    fun moving(raw: Float, thinking: Boolean, still: Boolean): Boolean {
        if (still) return false
        val goal = target(raw, thinking, still)
        return thinking || goal > 0f || shown > 0f || abs(amp - goal) > SETTLE_TARGET
    }

    companion object {
        /** Below this the level is silence: counted as 0, so a quiet room draws nothing. */
        const val QUIET = 0.02f
        const val THINK_AMP = 0.12f
        const val SETTLE = 0.002f
        /** The rings are settled within 0.5% of their target. */
        const val SETTLE_TARGET = 0.005f
        const val SPIN_DEG_PER_S = 24f

        fun shownLevel(raw: Float): Float = if (raw < QUIET) 0f else raw.coerceAtMost(1f)
    }
}

/**
 * The gate in Compose: one withFrameNanos chain that runs only while [CruMotion.moving] says so, and only
 * while Cru's window is resumed and the field is on screen ([onScreen]). The live level is watched as a flow
 * (no frames), mapped to "above the quiet line": a still room recomposes nothing and draws nothing. Following
 * the spoken reply ([follow]) runs in the same chain while Speaking.
 */
@Stable
class CruMotionState {
    val motion = CruMotion()
    /** The last frame drawn: read in draw scopes only, so a frame is a draw, not a recomposition. */
    var frame by mutableLongStateOf(0L)
    /** The field is laid out inside the window. */
    var onScreen by mutableStateOf(false)
    /** The mic is laid out inside the window: it follows the level too, also where no field is drawn (the chat view). */
    var micOnScreen by mutableStateOf(false)
    /** A per-frame hook while Speaking (the reply followed down as it is said); returns false when done. */
    var follow by mutableStateOf<((Long) -> Boolean)?>(null)
}

@Composable
fun rememberCruMotion(phase: Phase, level: StateFlow<Float>, still: Boolean): CruMotionState {
    val st = remember { CruMotionState() }
    val thinking = phase == Phase.Thinking
    val lifecycle by LocalLifecycleOwner.current.lifecycle.currentStateFlow.collectAsState()
    val resumed = lifecycle.isAtLeast(Lifecycle.State.RESUMED)
    var live by remember { mutableStateOf(false) }
    LaunchedEffect(level, still) {
        level.map { !still && CruMotion.shownLevel(it) > 0f }.distinctUntilChanged().collect { live = it }
    }
    val follow = st.follow
    // Thinking moves the field only (its slow spin): where the mic alone is on screen (the chat view) it counts
    // for nothing, so the mic's rings settle at rest, as the web's (level 0 outside listening and speaking), and
    // no frames run for the rest of the turn.
    val spin = thinking && st.onScreen
    // The one gate (1.3): Cru's window in front, the field or the mic on screen, motion allowed. Following the
    // spoken reply goes through it too: hidden, off screen or under reduced motion nothing runs, not even that.
    val gate = resumed && (st.onScreen || st.micOnScreen) && !still
    LaunchedEffect(gate, live, spin, follow) {
        if (!gate) return@LaunchedEffect
        try {
            while (true) {
                val more = withFrameNanos { now ->
                    val raw = level.value
                    val was = st.motion.moving(raw, spin, still)
                    st.motion.step(now, raw, spin, still)
                    var going = st.motion.moving(raw, spin, still)
                    // A frame of the field is a draw: only when it stepped, never for the following alone.
                    if (was || going) st.frame = now
                    if (follow != null) { if (follow(now)) going = true else st.follow = null }
                    going
                }
                if (!more) break
            }
        } finally { st.motion.rest() }
    }
    return st
}

/** A field's place in the window: the gate's "on screen", false when it leaves the composition. */
@Composable
fun Modifier.cruOnScreen(st: CruMotionState): Modifier {
    DisposableEffect(st) { onDispose { st.onScreen = false } }
    return this.onGloballyPositioned { val b = it.boundsInWindow(); st.onScreen = b.width > 0f && b.height > 0f }
}

/** The mic's place in the window, as [cruOnScreen]'s for the field: the gate runs for the mic alone where no field is. */
@Composable
fun Modifier.cruMicOnScreen(st: CruMotionState): Modifier {
    DisposableEffect(st) { onDispose { st.micOnScreen = false } }
    return this.onGloballyPositioned { val b = it.boundsInWindow(); st.micOnScreen = b.width > 0f && b.height > 0f }
}

/**
 * Cru's field (docs/build/redesign-5.md 3.6): the head (48) in a 104 disc, the two usage rings inside it
 * (CruRings), round it 12 contour rings in the state's colours (circles at a still level, deformed by the
 * shown level, turning slowly while Thinking), and the projects as two-letter cells on faint still strands.
 * Draws over time only through [motion] (the gate); a still state is one frame.
 */
@Composable
fun CruField(
    tone: CruTone,
    motion: CruMotionState,
    still: Boolean,
    cells: List<Cell>,
    rings: CruRings.Model,
    modifier: Modifier = Modifier,
) {
    val measurer = rememberTextMeasurer()
    val letterStyle = remember { DsType.Figures.copy(fontSize = 10.sp, fontWeight = androidx.compose.ui.text.font.FontWeight.Medium, color = DsColors.T2) }
    val letters = remember(cells) { HashMap<String, TextLayoutResult>() }
    Box(modifier.cruOnScreen(motion).clipToBounds(), contentAlignment = Alignment.Center) {
        Canvas(Modifier.matchParentSize()) {
            // Read here only: a frame of the gate is a draw.
            @Suppress("UNUSED_VARIABLE") val f = motion.frame
            val m = motion.motion
            val c = center
            val disc = DISC_R.dp.toPx()

            // Strands, still: from the disc's edge to each cell.
            val cw = CELL_W.dp.toPx(); val ch = CELL_H.dp.toPx()
            val at = cells.indices.map { CruCells.place(it, cells.size, size.width, size.height, 1.dp.toPx()) }
            for (p in at) {
                val d = hypot(p.x - c.x, p.y - c.y)
                if (d <= disc + ch) continue
                val ux = (p.x - c.x) / d; val uy = (p.y - c.y) / d
                drawLine(DsColors.Line2, Offset(c.x + ux * disc, c.y + uy * disc), Offset(p.x - ux * ch * 0.6f, p.y - uy * ch * 0.6f), strokeWidth = DsDimens.Hairline.toPx())
            }

            // Contour rings round the disc.
            contours(tone, if (still) 0f else m.amp, if (still) 0f else m.spin, if (still) 0f else m.t, disc)

            // The disc, its hairline edge.
            drawCircle(DsColors.Bg0, disc, c)
            drawCircle(DsColors.Line, disc - DsDimens.Hairline.toPx() / 2, c, style = Stroke(DsDimens.Hairline.toPx()))
            // The usage rings: week outer (46), five hours inner (38).
            ring(rings.week, RING_WEEK.dp.toPx())
            ring(rings.five, RING_FIVE.dp.toPx())

            // The cells: two letters in a 28 x 20 --bg2 cell, --line-2 edge, radius 6, the status dot at the top right.
            for ((i, p) in at.withIndex()) {
                val cell = cells[i]
                val tl = Offset(p.x - cw / 2f, p.y - ch / 2f)
                val r = CornerRadius(6.dp.toPx())
                drawRoundRect(DsColors.Bg2, tl, Size(cw, ch), r)
                drawRoundRect(DsColors.Line2, tl + Offset(0.5f, 0.5f), Size(cw - 1f, ch - 1f), r, style = Stroke(DsDimens.Hairline.toPx()))
                val lay = letters.getOrPut(cell.letters) { measurer.measure(cell.letters, letterStyle) }
                drawText(lay, topLeft = Offset(p.x - lay.size.width / 2f, p.y - lay.size.height / 2f))
                cell.kind.dot?.let { col ->
                    val dr = 3.dp.toPx()
                    val dc = Offset(tl.x + cw - 2.dp.toPx(), tl.y + 2.dp.toPx())
                    drawCircle(DsColors.Bg0, dr + DsDimens.Drawn.toPx(), dc)
                    drawCircle(col, dr, dc)
                }
            }
        }
        // The head, 48, in the disc's middle: the mark itself, never redrawn or recoloured.
        RobotHead(Modifier.size(HEAD.dp), size = HEAD.dp)
    }
}

/** The disc's radius, the rings' (centre lines), the head, a cell. */
const val DISC_R = 52f
const val RING_WEEK = 46f
const val RING_FIVE = 38f
private const val HEAD = 48
private const val CELL_W = 28f
private const val CELL_H = 20f
private const val CONTOURS = 12
private const val POINTS = 96

/** One usage ring: its segments' arcs (stroke 3, butt ends) and its pace tick (a --t1 radial line 2 wide, 5 each side). */
private fun DrawScope.ring(r: CruRings.Ring, radius: Float) {
    val tl = Offset(center.x - radius, center.y - radius)
    val sz = Size(radius * 2, radius * 2)
    val stroke = Stroke(3.dp.toPx(), cap = StrokeCap.Butt)
    for (a in r.arcs) {
        val sweep = (a.a1 - a.a0).toFloat()
        if (sweep <= 0f) continue
        drawArc(CruRings.color(a), (a.a0 - 90.0).toFloat(), sweep, false, tl, sz, style = stroke)
    }
    r.tick?.let { deg ->
        val rad = Math.toRadians(deg - 90.0)
        val ux = cos(rad).toFloat(); val uy = sin(rad).toFloat()
        val d = 5.dp.toPx()
        drawLine(DsColors.T1, Offset(center.x + ux * (radius - d), center.y + uy * (radius - d)), Offset(center.x + ux * (radius + d), center.y + uy * (radius + d)), strokeWidth = DsDimens.S05.toPx())
    }
}

/**
 * The 12 contour rings, from the disc outwards, alternating the state's two colours at 30% (inner) to 6%
 * (outer). At [amp] 0 perfect circles; the shown level swells and bends them (three slow lobes, more out).
 */
private fun DrawScope.contours(tone: CruTone, amp: Float, spin: Float, t: Float, disc: Float) {
    val c = center
    val first = disc + 6.dp.toPx()
    val room = min(size.width, size.height) / 2f - 2.dp.toPx() - first
    val gap = (room / CONTOURS).coerceIn(3.dp.toPx(), 7.dp.toPx())
    val stroke = Stroke(1.dp.toPx())
    rotate(spin, c) {
        for (i in 0 until CONTOURS) {
            val f = (i + 1f) / CONTOURS
            val base = first + i * gap
            val alpha = 0.30f - (0.30f - 0.06f) * (i / (CONTOURS - 1f))
            val col = (if (i % 2 == 0) tone.from else tone.to).copy(alpha = alpha)
            if (amp <= 0f) { drawCircle(col, base, c, style = stroke); continue }
            val swell = (3f + 16f * f) * amp * density
            val path = Path()
            for (s in 0..POINTS) {
                val an = s / POINTS.toFloat() * (2 * PI).toFloat()
                val shape = 0.55f * sin(an * 3f + t * 0.9f + f * 1.2f) + 0.30f * sin(an * 5f - t * 0.7f + f * 2.1f) + 0.15f * sin(an * 2f + t * 1.1f)
                val rr = base + swell * (0.5f + 0.5f * shape)
                val x = c.x + cos(an) * rr; val y = c.y + sin(an) * rr
                if (s == 0) path.moveTo(x, y) else path.lineTo(x, y)
            }
            path.close()
            drawPath(path, col, style = stroke)
        }
    }
}
