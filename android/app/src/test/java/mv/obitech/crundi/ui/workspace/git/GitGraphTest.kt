package mv.obitech.crundi.ui.workspace.git

import kotlinx.serialization.Serializable
import androidx.compose.ui.geometry.Offset
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.GitGraphRow
import mv.obitech.crundi.api.model.GitRefMark
import mv.obitech.crundi.api.model.GitSeg
import mv.obitech.crundi.ui.ds.DsGitDimens
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The graph's rows drawn from what the server laid out (2.5): the geometry from geometry.json, each part of a
 * row where it belongs, bends upright at both ends, lanes past the most drawn faded in the last column, and the
 * fixtures' rows meeting from one row to the next.
 */
class GitGraphTest {
    @Serializable private data class Fixture(val rows: List<GitGraphRow> = emptyList())

    private fun rows(name: String) = CrundiJson.decodeFromString<Fixture>(GitFx.graph(name)).rows
    private val g = GitGraphGeometry.parse(GitFx.git("geometry"))

    private val wide = g.wide
    private val phone = g.phone

    @Test fun theGeometryComesFromItsFile() {
        assertEquals(GitLaneSet(28f, 16f, 10f, 12, 10f), g.wide)
        assertEquals(GitLaneSet(44f, 12f, 10f, 6, 9f), g.panel)
        assertEquals(GitLaneSet(56f, 12f, 10f, 6, 9f), g.phone)
        assertEquals(1.5f, g.stroke); assertEquals(4f, g.dot); assertEquals(3.5f, g.merge); assertEquals(6f, g.head); assertEquals(3f, g.headDot)
        // The built-in sizes are the file's, so a picture without it draws the same.
        assertEquals(GitGraphGeometry.Default, g)
        assertEquals(g.phone, g.of(GitForm.Phone)); assertEquals(g.panel, g.of(GitForm.Panel)); assertEquals(g.wide, g.of(GitForm.Wide))
        // A file that leaves something out keeps the default for it; one that cannot be read is the default.
        assertEquals(20f, GitGraphGeometry.parse("""{"wide":{"lane":20}}""").wide.lane)
        assertEquals(GitGraphGeometry.Default.phone, GitGraphGeometry.parse("""{"wide":{"lane":20}}""").phone)
        assertEquals(GitGraphGeometry.Default, GitGraphGeometry.parse("not json"))
    }

    @Test fun eachPartOfARowIsWhereItBelongs() {
        val row = GitGraphRow("abc", lane = 1, color = 2, width = 3, segs = listOf(
            GitSeg(0, 0, 0, "through"), GitSeg(1, 1, 2, "in"), GitSeg(1, 2, 3, "out"),
        ))
        val s = GitGraphDraw.shapes(row, phone, px = 2f)
        val x = { lane: Int -> (10f + 12f * lane) * 2f }
        val h = 112f
        val byColor = s.strokes.associateBy { it.color }
        // through: top edge to bottom edge; in: top to the dot; out: the dot, sideways at its level, then down.
        assertEquals(listOf(Offset(x(0), 0f), Offset(x(0), h)), byColor[0]!!.points)
        assertEquals(listOf(Offset(x(1), 0f), Offset(x(1), h / 2)), byColor[2]!!.points)
        assertEquals(listOf(Offset(x(1), h / 2), Offset(x(2), h / 2), Offset(x(2), h)), byColor[3]!!.points)
        assertTrue(byColor[3]!!.bends)
        assertFalse(byColor[0]!!.bends)
        assertEquals(GraphDot(x(1), h / 2, 2, faded = false, kind = DotKind.Plain), s.dot)
        // The far strokes first, so the near ones lie on top.
        assertEquals(3, s.strokes.first().color)
    }

    @Test fun aBendTurnsOnceWithARoundedCorner() {
        // A line coming in from another lane runs down to the dot's level, then sideways to the dot.
        val row = GitGraphRow("m", parents = listOf("a", "b"), lane = 0, segs = listOf(GitSeg(2, 0, 4, "in")))
        val st = GitGraphDraw.shapes(row, wide, 1f).strokes.single()
        assertEquals(listOf(Offset(42f, 0f), Offset(42f, 14f), Offset(10f, 14f)), st.points)
        // The corner is the set's, never more than the spacing less 3 (so neighbours' corners do not touch).
        assertEquals(10f, st.corner)
        assertEquals(9f, GitGraphDraw.corner(phone, 1f))
        assertEquals(5f, GitGraphDraw.corner(GitLaneSet(lane = 8f, corner = 10f), 1f))
        // A through line that changes lanes turns twice at the row's middle: one rounded step.
        val t = GitGraphDraw.shapes(GitGraphRow("t", lane = 0, segs = listOf(GitSeg(1, 2, 0, "through"))), wide, 1f).strokes.single()
        assertEquals(listOf(Offset(26f, 0f), Offset(26f, 14f), Offset(42f, 14f), Offset(42f, 28f)), t.points)
    }

    @Test fun headMergeAndUncommittedDots() {
        val m = GitGraphRow("m", parents = listOf("a", "b"), lane = 0)
        assertEquals(DotKind.Merge, GitGraphDraw.shapes(m, wide, 1f).dot.kind)
        assertEquals(DotKind.Head, GitGraphDraw.shapes(m, wide, 1f, head = true).dot.kind)
        val w = GitGraphDraw.work(1, down = true, wide, 1f)
        assertEquals(DotKind.Work, w.dot.kind)
        assertEquals(listOf(Offset(26f, 14f), Offset(26f, 28f)), w.strokes.single().points)
        assertTrue(w.strokes.single().dashed)
        // HEAD not among the rows: no line down.
        assertTrue(GitGraphDraw.work(1, down = false, wide, 1f).strokes.isEmpty())
        // The line goes on to HEAD's ring: straight through a row above it (origin/dev over dev), under its own lines,
        // then from the top of HEAD's row to its ring.
        val above = GitGraphRow("o", parents = listOf("h"), lane = 0, segs = listOf(GitSeg(0, 0, 0, "out")))
        val through = GitGraphDraw.shapes(above, wide, 1f, work = WorkLine.Through, workLane = 0).strokes
        assertEquals(listOf(Offset(10f, 0f), Offset(10f, 28f)), through.first().points)
        assertTrue(through.first().dashed); assertFalse(through.last().dashed)
        val toRing = GitGraphDraw.shapes(m, wide, 1f, head = true, work = WorkLine.ToDot, workLane = 0).strokes.first()
        assertEquals(listOf(Offset(10f, 0f), Offset(10f, 14f)), toRing.points)
        assertTrue(GitGraphDraw.shapes(m, wide, 1f).strokes.none { it.dashed })
    }

    @Test fun lanesPastTheMostDrawnShareTheLastColumnFaded() {
        val many = rows("many-branches")
        assertEquals(12, many.maxOf { it.width })
        assertEquals(6, graphColumns(many, phone))
        assertEquals(12, graphColumns(many, wide))
        val far = many.first { it.lane >= 6 }
        val s = GitGraphDraw.shapes(far, phone, 1f)
        assertTrue(s.dot.faded)
        assertEquals(GitGraphDraw.laneX(5, phone, 1f), s.dot.x)
        // Lanes inside the most drawn are whole.
        assertFalse(GitGraphDraw.shapes(many.first { it.lane == 0 }, phone, 1f).dot.faded)
        assertEquals(DsGitDimens.LaneFaded, .4f)
    }

    @Test fun eachRowMeetsTheNext() {
        for (name in listOf("one-merge", "crossing", "many-branches")) {
            val rs = rows(name)
            for (i in 0 until rs.size - 1) {
                val bottom = rs[i].segs.filter { it.part != "in" }.map { it.to }.toSet()
                val top = rs[i + 1].segs.filter { it.part != "out" }.map { it.from }.toSet()
                assertEquals("$name: row $i's bottom edge meets row ${i + 1}'s top", bottom, top)
            }
        }
    }

    @Test fun aMergeIsDrawnAsOneAndColoursAreTheSeriesPalette() {
        val m = rows("one-merge")
        assertTrue(m[0].isMerge)
        assertEquals(DotKind.Merge, GitGraphDraw.shapes(m[0], wide, 1f).dot.kind)
        assertEquals(2, graphColumns(m, wide))
        assertEquals(DsColors.Series1, DsGitDimens.lane(0))
        assertEquals(DsColors.Series8, DsGitDimens.lane(7))
        assertEquals(DsColors.Series1, DsGitDimens.lane(8))
        // The column: 12 and the lanes' spacing for each, and 4 more when wide (the mockup's).
        assertEquals(12f + 16 * 2 + 4, GitGraphDraw.widthOf(2, wide, true).value)
        assertEquals(12f + 12 * 6, GitGraphDraw.widthOf(30, phone, false).value)
    }

    @Test fun refsAndWorktreesReadFromTheRows() {
        // The server's samples: the current branch on its tip, and a detached HEAD as its own mark.
        val main = rows("crossing").first { r -> r.refs.any { it.current } }.refs.first()
        assertEquals("main" to "branch", main.name to main.kind)
        val head = rows("detached").flatMap { it.refs }.single { it.kind == "head" }
        assertEquals("HEAD", head.name); assertEquals(null, head.worktree)
        // None of them has an upstream on the same commit, a branch in another worktree or a tag: the route's shape
        // (shapeRefs in src/git-routes.js), held here in a small sample of its own.
        val own = CrundiJson.decodeFromString<Fixture>(
            """{"rows":[{"hash":"a1","parents":["b2"],"refs":[
              {"name":"dev","kind":"branch","current":true,"remote":"origin/dev","worktree":null},
              {"name":"fix/login","kind":"branch","current":false,"remote":null,"worktree":{"dir":"/home/me/wt/fix","name":"fix"}},
              {"name":"origin/main","kind":"remote"},
              {"name":"v1.22.0","kind":"tag"},
              {"name":"HEAD","kind":"head","worktree":{"dir":"/home/me/wt/spike","name":"spike"}}]}]}""",
        ).rows.single().refs
        assertTrue(own[0].current); assertEquals("origin/dev", own[0].remote)
        assertEquals("fix", own[1].worktree?.name); assertEquals("/home/me/wt/fix", own[1].worktree?.dir)
        assertEquals(listOf("branch", "branch", "remote", "tag", "head"), own.map { it.kind })
        assertEquals("spike", own[4].worktree?.name)
        assertEquals(GitMenuOn.Commit, markOn(GitRefMark("HEAD", "head")))
    }
}
