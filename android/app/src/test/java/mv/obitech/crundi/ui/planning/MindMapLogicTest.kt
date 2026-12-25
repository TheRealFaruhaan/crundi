package mv.obitech.crundi.ui.planning

import mv.obitech.crundi.api.model.LinkInfo
import mv.obitech.crundi.api.model.LinkedTask
import mv.obitech.crundi.api.model.MindMap
import mv.obitech.crundi.api.model.MindNode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The Mindmap's pure parts (spec 7c, 3.2): the filters, the words, the plan with its typed box and add boxes, Move's places. */
class MindMapLogicTest {
    private val done = LinkInfo(kind = "task", project = "crundi", taskId = "t9", title = "Old", status = "done")
    private val m = MindMap(listOf(
        MindNode("r", "Root", project = "crundi", effectiveProject = "crundi"),
        MindNode("a", "Alpha", parentId = "r", effectiveProject = "crundi", linkedTask = LinkedTask("crundi", "t9"), linkedTaskInfo = done),
        MindNode("a1", "Under alpha", parentId = "a", effectiveProject = "crundi"),
        MindNode("b", "Beta", parentId = "r", effectiveProject = "crundi"),
        MindNode("g", "General idea"),
    ))
    private val byId = m.nodes.associateBy { it.id }
    private fun n(id: String) = byId.getValue(id)

    @Test fun filtersWalkUpThroughTheIdeasAbove() {
        assertTrue(mindPasses(n("a1"), byId, emptySet(), showFinished = true))
        // Show finished off: the finished card's idea and what is under it go.
        assertFalse(mindPasses(n("a"), byId, emptySet(), showFinished = false))
        assertFalse(mindPasses(n("a1"), byId, emptySet(), showFinished = false))
        assertTrue(mindPasses(n("b"), byId, emptySet(), showFinished = false))
        // A project switched off; General is the ideas in none.
        assertFalse(mindPasses(n("b"), byId, setOf("crundi"), showFinished = true))
        assertFalse(mindPasses(n("g"), byId, setOf(MindFilter.GENERAL), showFinished = true))
        assertTrue(mindPasses(n("g"), byId, setOf("crundi"), showFinished = true))
    }

    @Test fun theWordsAreTheWebs() {
        assertEquals("None found", mindFoundWords(0))
        assertEquals("1 idea", mindFoundWords(1))
        assertEquals("3 ideas", mindFoundWords(3))
        assertEquals("1 idea hidden", mindHiddenWords(1))
        assertEquals("4 ideas hidden", mindHiddenWords(4))
        assertEquals("All projects", mindProjectsWords(3, 0))
        assertEquals("2 of 3 projects", mindProjectsWords(3, 1))
        assertEquals("Press Delete again to delete it", armedWords(0))
        assertEquals("Press Delete again to delete it and the 1 idea under it", armedWords(1))
        assertEquals("Press Delete again to delete it and the 2 ideas under it", armedWords(2))
    }

    @Test fun theLinkLineSaysTheCardOrTheScope() {
        val name: (String) -> String = { if (it == "crundi") "Crundi" else it }
        assertEquals("Kanban: Crundi · Old [Done]", mindLinkLine(n("a"), name)!!.text)
        assertEquals("Scoped to project “Crundi” (no task linked)", mindLinkLine(n("r"), name)!!.text)
        assertEquals("In project “Crundi” (from the idea above)", mindLinkLine(n("b"), name)!!.text)
        assertNull(mindLinkLine(n("g"), name))
        val gone = n("b").copy(linkedTask = LinkedTask("crundi", "x"), linkedTaskInfo = LinkInfo(kind = "task", missing = true))
        assertEquals("Linked item no longer exists", mindLinkLine(gone, name)!!.text)
    }

    private fun plan(draft: MindDraft? = null, collapsed: Collection<String> = emptyList()) =
        mindPlan(m, { true }, collapsed, false, draft, null, null, emptySet(), { 40f }, 235f, 14f, 180f)

    @Test fun theTypedBoxStandsWhereTheIdeaWillGo() {
        val p = plan(MindDraft("r", "a"))
        val a = p.places.getValue("a"); val d = p.places.getValue("draft:"); val b = p.places.getValue("b")
        assertEquals(a.x, d.x, 0.01f)
        assertTrue(d.y > a.y && d.y < b.y)
        // A new top-level idea goes last.
        val top = plan(MindDraft(null))
        assertTrue(top.places.getValue("draft:").y > top.places.getValue("g").y)
    }

    @Test fun everyOpenIdeaHasItsAddBox() {
        val p = plan()
        // After an idea's own ideas, in their column.
        val addR = p.places.getValue("add:r")
        assertEquals(p.places.getValue("a").x, addR.x, 0.01f)
        assertTrue(addR.y > p.places.getValue("b").y)
        // Beside a leaf, level with it, one column on.
        val addB = p.places.getValue("add:b")
        assertEquals(p.places.getValue("b").x + 235f, addB.x, 0.01f)
        assertEquals(p.places.getValue("b").y, addB.y, 0.01f)
        // A folded idea has none, and its ideas are not placed.
        val f = plan(collapsed = listOf("a"))
        assertFalse("add:a" in f.places)
        assertFalse("a1" in f.places)
    }

    @Test fun moveOffersEveryIdeaButItselfItsOwnAndItsParent() {
        assertEquals(listOf("b", "g"), movePlaces(m, n("a")).map { it.key })
        assertEquals(listOf(1, 0), movePlaces(m, n("a")).map { it.level })
        assertEquals(listOf("a", "a1", "b"), movePlaces(m, n("g")).map { it.key }.drop(1).take(3))
    }

    @Test fun finishedAndFound() {
        assertTrue(n("a").finished())
        assertFalse(n("b").finished())
        assertTrue(n("a").matches("alp"))
        assertFalse(n("a").matches(""))
    }

    @Test fun ctrlShiftArrowsWalkAsTheWebs() {
        val w = MindMap(listOf(
            MindNode("t", "Trip"), MindNode("f", "Flights", parentId = "t"), MindNode("h", "Hotel", parentId = "t"), MindNode("v", "Visa", parentId = "t"),
            MindNode("w", "Work"), MindNode("bu", "Budget", parentId = "w"),
        ))
        val ids = w.nodes.associateBy { it.id }
        fun go(from: String, d: MindNext, collapsed: Collection<String> = emptyList()) = mindWalk(w, { true }, collapsed, false, ids.getValue(from), d)
        // Down runs on into the next parent's ideas; up comes back.
        assertEquals("bu", go("v", MindNext.WalkDown))
        assertEquals("v", go("bu", MindNext.WalkUp))
        assertEquals("w", go("t", MindNext.WalkDown))
        assertNull(go("t", MindNext.WalkUp))
        // Left its parent; right the middle of three (the earlier of two middles), a folded idea's too.
        assertEquals("t", go("h", MindNext.WalkLeft))
        assertNull(go("t", MindNext.WalkLeft))
        assertEquals("h", go("t", MindNext.WalkRight))
        assertEquals("h", go("t", MindNext.WalkRight, collapsed = listOf("t")))
        assertNull(go("f", MindNext.WalkRight))
        // A folded parent's ideas are not on the level.
        assertEquals("w", go("t", MindNext.WalkDown, collapsed = listOf("t")))
        assertEquals("v", go("h", MindNext.WalkDown, collapsed = listOf("w")))
        assertNull(go("v", MindNext.WalkDown, collapsed = listOf("w")))
    }

    @Test fun aWalkedToIdeaComesIntoViewMovingAsLittleAsItCan() {
        val view = androidx.compose.ui.unit.IntSize(400, 300)
        val at = androidx.compose.ui.geometry.Offset.Zero
        // In view: nothing moves.
        assertNull(mindRevealOffset(20f, 20f, 200f, 60f, 1f, at, view, 16f))
        // Below: up just enough to leave the margin under it.
        assertEquals(androidx.compose.ui.geometry.Offset(0f, -(500f - 284f)), mindRevealOffset(20f, 460f, 200f, 500f, 1f, at, view, 16f))
        // To the right, at half size: left just enough.
        assertEquals(androidx.compose.ui.geometry.Offset(-(450f - 384f), 0f), mindRevealOffset(700f, 40f, 900f, 80f, 0.5f, at, view, 16f))
        // Above and left of a moved map: back to the margin.
        assertEquals(androidx.compose.ui.geometry.Offset(16f - (-80f), 16f - (-40f)) + androidx.compose.ui.geometry.Offset(-100f, -100f),
            mindRevealOffset(20f, 60f, 100f, 90f, 1f, androidx.compose.ui.geometry.Offset(-100f, -100f), view, 16f))
        // No view yet: nothing.
        assertNull(mindRevealOffset(0f, 0f, 10f, 10f, 1f, at, androidx.compose.ui.unit.IntSize.Zero, 16f))
    }

    @Test fun aLinkToADeletedCardIsNotDrawnAsALiveOne() {
        val li = LinkInfo(kind = "task", project = "crundi", title = "Ship the map", status = "done")
        fun tag(l: LinkInfo) = mindTags(MindNode("b", "Beta", linkedTask = LinkedTask("crundi", "x"), linkedTaskInfo = l)) { it }.single()
        assertEquals("kanban", tag(li).icon)
        assertEquals("unlink", tag(li.copy(deleted = true)).icon)
        assertEquals("removed", tag(li.copy(deleted = true)).text)
        assertEquals("Kanban: crundi · Ship the map [Done, deleted]", tag(li.copy(deleted = true)).said)
        val gone = mindLinkLine(MindNode("b", "Beta", linkedTask = LinkedTask("crundi", "x"), linkedTaskInfo = li.copy(deleted = true))) { "Crundi" }!!
        assertEquals("Kanban: Crundi · Ship the map [Done, deleted]", gone.text)
        assertEquals(false, gone.open)
        assertEquals("Kanban: Crundi · Ship the map [Done]", mindLinkLine(MindNode("b", "Beta", linkedTask = LinkedTask("crundi", "x"), linkedTaskInfo = li)) { "Crundi" }!!.text)
    }

    /** A new idea typed under one deleted elsewhere goes to the nearest above that is there, or the top, with its words; one under another new idea stays there. */
    @Test fun anUnsavedIdeaUnderADeletedOneGoesToTheTop() {
        val kept = MindKept()
        kept.pending += MindNode("new-1", "Words", parentId = "gone")
        kept.pending += MindNode("new-2", "Under it", parentId = "new-1")
        kept.pending += MindNode("new-3", "Fine", parentId = "r")
        kept.moveOrphans(mapOf("r" to null))
        assertEquals(listOf(null, "new-1", "r"), kept.pending.map { it.parentId })
        assertEquals(listOf("Words", "Under it", "Fine"), kept.pending.map { it.text })
        // The idea above the deleted one is still there: it hangs from that.
        val two = MindKept()
        two.moveOrphans(mapOf("r" to null, "a" to "r", "b" to "a"))
        two.pending += MindNode("new-1", "Words", parentId = "b")
        two.moveOrphans(mapOf("r" to null))
        assertEquals("r", two.pending.single().parentId)
    }

    /** An idea deleted here takes the new ones under it along, however deep; others stay. */
    @Test fun aDeletedIdeaTakesItsUnsavedOnesAlong() {
        val kept = MindKept()
        kept.moveOrphans(mapOf("r" to null, "a" to "r", "b" to "a", "c" to "r"))
        kept.pending += MindNode("new-1", "Deep", parentId = "b")
        kept.pending += MindNode("new-2", "Deeper", parentId = "new-1")
        kept.pending += MindNode("new-3", "Beside", parentId = "c")
        kept.deleted("a")
        assertEquals(listOf("Beside"), kept.pending.map { it.text })
    }
}
