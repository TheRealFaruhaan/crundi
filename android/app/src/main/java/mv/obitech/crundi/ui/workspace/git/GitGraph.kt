package mv.obitech.crundi.ui.workspace.git

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.serialization.Serializable
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.GitGraphRow
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.theme.DsColors

/*
 * One row of the graph (G6), drawn from what the server laid out (2.5, D2): the dot in `lane` at the row's middle,
 * and each of `segs` as one stroke. The client never works the lanes out.
 *
 * A bend is not a cubic (the Director's ruling, 0.3): the line leaves or meets the dot's level, runs sideways and
 * turns once with a rounded corner. A dot is filled, a merge a ring, HEAD a ring with a dot in --t1. The sizes are
 * scripts/fixtures/git/geometry.json, three sets (wide, panel, phone), held equal to the copy in the test
 * resources. Lanes past the most drawn share the last column at 40%. Drawn only when its row is composed: nothing
 * here moves by itself.
 */

/** One form's sizes, in dp: a row's height, a lane's spacing, the first lane's middle, the most lanes, a bend's corner. */
@Immutable
@Serializable
data class GitLaneSet(val row: Float = 28f, val lane: Float = 16f, val first: Float = 10f, val max: Int = 12, val corner: Float = 10f)

/** geometry.json: the three forms, then the stroke, the dot's radius, a merge's ring, HEAD's ring and its dot. */
@Immutable
@Serializable
data class GitGraphGeometry(
    val wide: GitLaneSet = GitLaneSet(28f, 16f, 10f, 12, 10f),
    val panel: GitLaneSet = GitLaneSet(44f, 12f, 10f, 6, 9f),
    val phone: GitLaneSet = GitLaneSet(56f, 12f, 10f, 6, 9f),
    val stroke: Float = 1.5f,
    val dot: Float = 4f,
    val merge: Float = 3.5f,
    val head: Float = 6f,
    val headDot: Float = 3f,
) {
    fun of(form: GitForm): GitLaneSet = when (form) { GitForm.Wide -> wide; GitForm.Panel -> panel; GitForm.Phone -> phone }

    companion object {
        val Default = GitGraphGeometry()

        /** geometry.json as written; anything it leaves out keeps its default. */
        fun parse(json: String): GitGraphGeometry = runCatching { CrundiJson.decodeFromString(serializer(), json) }.getOrDefault(Default)
    }
}

/** The three forms of the Git tab: the full tab when wide, a workbench panel, the phone. */
enum class GitForm { Wide, Panel, Phone }

/** A stroke, in px: a polyline of [points] whose inner corners are rounded by [corner]. */
@Immutable
data class GraphStroke(val points: List<Offset>, val corner: Float, val color: Int, val faded: Boolean, val dashed: Boolean = false) {
    val bends get() = points.size > 2
}

/** The dot, in px. [kind]: plain, merge, head or work (the uncommitted changes). */
@Immutable
data class GraphDot(val x: Float, val y: Float, val color: Int, val faded: Boolean, val kind: DotKind)

enum class DotKind { Plain, Merge, Head, Work }

/**
 * The dashed line from "N files changed, not committed" down to HEAD's ring, in a row under it: [Through] a row above
 * HEAD (after a fetch, origin/dev sits over dev), [ToDot] HEAD's own row, from its top to the ring.
 */
enum class WorkLine { None, Through, ToDot }

/** What one row draws, in px. */
@Immutable
data class GraphShapes(val strokes: List<GraphStroke>, val dot: GraphDot)

object GitGraphDraw {
    /** A lane's column (lanes past the most drawn share the last), and whether it is faded. */
    fun column(lane: Int, s: GitLaneSet): Pair<Int, Boolean> = if (lane >= s.max) (s.max - 1) to true else lane to false

    /** The middle of a lane's column, in px at [px] per dp. */
    fun laneX(lane: Int, s: GitLaneSet, px: Float): Float = (s.first + s.lane * column(lane, s).first) * px

    /** The width of the lanes' column for [lanes] lanes in use (as the mockup: 12 + lanes x spacing, and 4 more when wide). */
    fun widthOf(lanes: Int, s: GitLaneSet, wide: Boolean): Dp = (12f + s.lane * lanes.coerceIn(1, s.max) + if (wide) 4f else 0f).dp

    /** A bend's corner: never more than the spacing less 3, so neighbours' corners do not touch. */
    fun corner(s: GitLaneSet, px: Float) = minOf(s.corner, s.lane - 3f) * px

    /**
     * The row's strokes and dot, in px. `through` straight down, or down to the dot's level, across and down again;
     * `in` down to the dot's level and across to the dot; `out` across from the dot and down. The farthest first, so
     * the near ones lie on top.
     */
    fun shapes(r: GitGraphRow, s: GitLaneSet, px: Float, head: Boolean = false, work: WorkLine = WorkLine.None, workLane: Int = 0): GraphShapes {
        val h = s.row * px
        val m = h / 2
        val q = corner(s, px)
        val x = { l: Int -> laneX(l, s, px) }
        val strokes = r.segs.sortedByDescending { kotlin.math.abs(it.from - it.to) + if (it.part == "through") 0 else kotlin.math.abs((if (it.part == "in") it.from else it.to) - r.lane) }.map { g ->
            val faded = column(g.from, s).second || column(g.to, s).second
            val pts = when (g.part) {
                "in" -> if (column(g.from, s).first == column(r.lane, s).first) listOf(Offset(x(g.from), 0f), Offset(x(r.lane), m))
                    else listOf(Offset(x(g.from), 0f), Offset(x(g.from), m), Offset(x(r.lane), m))
                "out" -> if (column(g.to, s).first == column(r.lane, s).first) listOf(Offset(x(r.lane), m), Offset(x(g.to), h))
                    else listOf(Offset(x(r.lane), m), Offset(x(g.to), m), Offset(x(g.to), h))
                else -> if (column(g.from, s).first == column(g.to, s).first) listOf(Offset(x(g.from), 0f), Offset(x(g.to), h))
                    else listOf(Offset(x(g.from), 0f), Offset(x(g.from), m), Offset(x(g.to), m), Offset(x(g.to), h))
            }
            GraphStroke(pts, q, g.color, faded)
        }
        val kind = when { head -> DotKind.Head; r.isMerge -> DotKind.Merge; else -> DotKind.Plain }
        // Under the row's own lines, so a lane that shares it keeps its colour.
        val dash = when (work) {
            WorkLine.None -> emptyList()
            WorkLine.Through -> listOf(GraphStroke(listOf(Offset(x(workLane), 0f), Offset(x(workLane), h)), 0f, -1, false, dashed = true))
            WorkLine.ToDot -> listOf(GraphStroke(listOf(Offset(x(workLane), 0f), Offset(x(workLane), m)), 0f, -1, false, dashed = true))
        }
        return GraphShapes(dash + strokes, GraphDot(x(r.lane), m, r.color, column(r.lane, s).second, kind))
    }

    /**
     * The "Uncommitted changes" row: a dashed ring in HEAD's lane, and a dashed line down when HEAD is among the rows
     * ([down]); the rows under it carry the line on to HEAD's ring ([WorkLine]).
     */
    fun work(lane: Int, down: Boolean, s: GitLaneSet, px: Float): GraphShapes {
        val h = s.row * px
        val x = laneX(lane, s, px)
        val strokes = if (down) listOf(GraphStroke(listOf(Offset(x, h / 2), Offset(x, h)), 0f, -1, false, dashed = true)) else emptyList()
        return GraphShapes(strokes, GraphDot(x, h / 2, -1, false, DotKind.Work))
    }

    /** A stroke as a path: straight runs, each inner corner a quarter turn of radius [GraphStroke.corner]. */
    fun path(st: GraphStroke): Path = Path().apply {
        val p = st.points
        moveTo(p[0].x, p[0].y)
        for (i in 1 until p.size - 1) {
            val a = p[i - 1]; val b = p[i]; val c = p[i + 1]
            val inLen = (b - a).getDistance(); val outLen = (c - b).getDistance()
            val r = minOf(st.corner, inLen / 2, outLen / 2)
            if (r <= 0f || inLen == 0f || outLen == 0f) { lineTo(b.x, b.y); continue }
            val before = b - (b - a) * (r / inLen)
            val after = b + (c - b) * (r / outLen)
            lineTo(before.x, before.y)
            quadraticTo(b.x, b.y, after.x, after.y)
        }
        lineTo(p.last().x, p.last().y)
    }
}

/** A lane's colour: the series palette by the server's 0 to 7 (O5), --t3 for the uncommitted row's dashes. */
private fun laneColor(c: Int, faded: Boolean): Color =
    (if (c < 0) DsColors.T3 else DsGitDimens.lane(c)).let { if (faded) it.copy(alpha = DsGitDimens.LaneFaded) else it }

/**
 * The lanes of one row, [columns] lanes wide (the widest in view, so every row's text starts in one place). [head]:
 * the commit HEAD is on. [rowBg] is what the row stands on: the dot cuts the lines with it.
 */
@Composable
fun GitGraphLanes(
    row: GitGraphRow, columns: Int, form: GitForm, modifier: Modifier = Modifier,
    geometry: GitGraphGeometry = GitGraphGeometry.Default, head: Boolean = false, rowBg: Color = DsColors.Bg0,
    work: WorkLine = WorkLine.None, workLane: Int = 0,
) {
    val s = geometry.of(form)
    Canvas(modifier.width(GitGraphDraw.widthOf(columns, s, form == GitForm.Wide)).height(s.row.dp)) {
        drawShapes(GitGraphDraw.shapes(row, s, density, head, work, workLane), geometry, density, rowBg)
    }
}

/** The lanes of the "Uncommitted changes" row. */
@Composable
fun GitGraphWork(lane: Int, down: Boolean, columns: Int, form: GitForm, modifier: Modifier = Modifier, geometry: GitGraphGeometry = GitGraphGeometry.Default, rowBg: Color = DsColors.Bg0) {
    val s = geometry.of(form)
    Canvas(modifier.width(GitGraphDraw.widthOf(columns, s, form == GitForm.Wide)).height(s.row.dp)) {
        drawShapes(GitGraphDraw.work(lane, down, s, density), geometry, density, rowBg)
    }
}

private fun androidx.compose.ui.graphics.drawscope.DrawScope.drawShapes(sh: GraphShapes, g: GitGraphGeometry, px: Float, rowBg: Color) {
    val dash = PathEffect.dashPathEffect(floatArrayOf(2 * px, 3 * px))
    for (st in sh.strokes) {
        val c = laneColor(st.color, st.faded)
        drawPath(GitGraphDraw.path(st), c, style = Stroke(width = g.stroke * px, cap = if (st.dashed) StrokeCap.Butt else StrokeCap.Round, pathEffect = if (st.dashed) dash else null))
    }
    val d = sh.dot
    val at = Offset(d.x, d.y)
    // The row's own colour under the dot, so the lines stop short of it.
    drawCircle(rowBg, 7f * px, at)
    val ring = Stroke(g.stroke * px)
    when (d.kind) {
        DotKind.Work -> drawCircle(DsColors.T2, g.dot * px, at, style = Stroke(g.stroke * px, pathEffect = PathEffect.dashPathEffect(floatArrayOf(2 * px, 2 * px))))
        DotKind.Head -> { drawCircle(DsColors.T1, g.head * px, at, style = ring); drawCircle(DsColors.T1, g.headDot * px, at) }
        DotKind.Merge -> drawCircle(laneColor(d.color, d.faded), g.merge * px, at, style = ring)
        DotKind.Plain -> drawCircle(laneColor(d.color, d.faded), g.dot * px, at)
    }
}

/** How many lane columns a page of rows needs: the widest row, capped at the most drawn. */
fun graphColumns(rows: List<GitGraphRow>, s: GitLaneSet): Int =
    (rows.maxOfOrNull { r -> maxOf(r.width, r.lane + 1, (r.segs.maxOfOrNull { maxOf(it.from, it.to) } ?: 0) + 1) } ?: 1).coerceIn(1, s.max)
