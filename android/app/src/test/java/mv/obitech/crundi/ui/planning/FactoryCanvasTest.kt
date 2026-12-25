package mv.obitech.crundi.ui.planning

import androidx.compose.ui.geometry.Offset
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.Factory
import mv.obitech.crundi.api.model.FactoryValidation
import mv.obitech.crundi.api.model.Position
import mv.obitech.crundi.screens.FakeApi
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The canvas draws a factory as the web's does (F23, F38, F217, F220, F247): every factory the web's layout is held
 * to, tidied, drawn by tools/factory-flow/src/convert.js toFlow for the boxes this canvas draws
 * (android/tools/gen-factory-data.mjs, factory-canvas.json), with every frame open, every frame closed, each
 * department closed alone, and a dry run's holder on every step of the big one (which moves nothing: the step says
 * it). The department frames (a closed one: its small box) and their heads' widths, the Director's frame, every
 * connection's route as drawn, its lane, runs and words are the web's to the pixel; and Tidy gives the server's
 * positions (factory-layout.json).
 */
class FactoryCanvasTest {
    private val data = FakeApi.json("factory-canvas")
    private val cases = data["cases"]!!.jsonArray.map { it.jsonObject }
    private val factories = data["factories"]!!.jsonObject
    private val validations = data["validations"]!!.jsonObject

    private fun JsonObject.d(k: String): Double? = this[k]?.jsonPrimitive?.doubleOrNull
    private fun near(what: String, want: Double?, have: Double?, by: Double = 0.01) {
        if (want == null) { assertNull(what, have); return }
        assertNotNull(what, have)
        assertEquals(what, want, have!!, by)
    }

    /** A case's factory and the canvas the app draws for it, with the case's closed departments. */
    private fun drawn(c: JsonObject): Triple<String, Factory, GraphModel> {
        val name = c["name"]!!.jsonPrimitive.content
        val key = c["factory"]!!.jsonPrimitive.content
        val f = CrundiJson.decodeFromJsonElement<Factory>(factories[key]!!)
        val v = CrundiJson.decodeFromJsonElement<FactoryValidation>(validations[key]!!)
        val closed = c["closed"]!!.jsonArray.map { it.jsonPrimitive.content }.toSet()
        return Triple(name, f, GraphModel(f, closed, nodeIssues = nodeIssues(v), errors = nodeErrors(v)))
    }

    @Test fun `the frames, heads, routes, lanes and words are the web's for every factory, open, closed and closed after Tidy`() {
        assertTrue(cases.size >= 29 && cases.any { it["name"]!!.jsonPrimitive.content == "the big factory, every department closed" })
        assertTrue("a closed box with a warning is drawn", validations.values.any { it.jsonObject["warnings"]!!.jsonArray.isNotEmpty() })
        for (c in cases) {
            val (name, _, m) = drawn(c)
            // The frames: an open one round its members, lanes and own lines, a closed one its small box at its manager's place.
            val frames = c["frames"]!!.jsonArray.map { it.jsonObject }
            assertEquals("$name: the frames", frames.map { it["id"]!!.jsonPrimitive.content }.sorted(), m.frames.map { it.id }.sorted())
            for (w in frames) {
                val id = w["id"]!!.jsonPrimitive.content
                val fr = m.frameOf(id)!!
                assertEquals("$name: $id closed", w["closed"]!!.jsonPrimitive.content.toBoolean(), fr.closed)
                near("$name: frame $id x", w.d("x"), fr.rect.x.toDouble()); near("$name: frame $id y", w.d("y"), fr.rect.y.toDouble())
                if (!fr.closed) {
                    near("$name: frame $id width", w.d("w"), fr.rect.w.toDouble()); near("$name: frame $id height", w.d("h"), fr.rect.h.toDouble())
                    near("$name: frame $id's head width", w.d("headW"), fr.headW?.toDouble())
                }
                else assertEquals("$name: closed $id width", GraphSize.CLOSED_W, fr.rect.w, 0.01f)
            }
            val dir = c["director"]?.takeIf { it is JsonObject }?.jsonObject
            if (dir == null) assertNull("$name: no Director's frame", m.director)
            else {
                val r = m.director!!.rect
                near("$name: the Director's frame x", dir.d("x"), r.x.toDouble()); near("$name: the Director's frame y", dir.d("y"), r.y.toDouble())
                near("$name: the Director's frame width", dir.d("w"), r.w.toDouble()); near("$name: the Director's frame height", dir.d("h"), r.h.toDouble())
                near("$name: the Director's head width", dir.d("headW"), m.director!!.headW?.toDouble())
            }
            // The connections drawn, and for each its route, its lane, its runs to and from it, and its words.
            val edges = c["edges"]!!.jsonArray.map { it.jsonObject }
            assertEquals("$name: the connections drawn", edges.map { it["id"]!!.jsonPrimitive.content }.sorted(), m.routes.map { it.edge.id }.sorted())
            for (w in edges) {
                val id = w["id"]!!.jsonPrimitive.content
                val r = m.routes.first { it.edge.id == id }
                val g = m.geo.getValue(id)
                assertEquals("$name: $id from", w["source"]!!.jsonPrimitive.content, r.source)
                assertEquals("$name: $id to", w["target"]!!.jsonPrimitive.content, r.target)
                assertEquals("$name: $id says", w["label"]!!.jsonPrimitive.content, r.words)
                val route = w["route"]?.jsonArray?.map { it.jsonObject }
                if (route == null) assertNull("$name: $id has no route", g.route)
                else {
                    val have = g.route
                    assertNotNull("$name: $id's route", have)
                    assertEquals("$name: $id's route's points ${have!!.map { it.x to it.y }}", route.size, have.size)
                    route.forEachIndexed { i, p -> near("$name: $id route x$i", p.d("x"), have[i].x, 0.051); near("$name: $id route y$i", p.d("y"), have[i].y, 0.051) }
                }
                near("$name: $id lane", w.d("laneX"), g.laneX)
                near("$name: $id run down", w.d("laneDown"), g.laneDown)
                near("$name: $id run up", w.d("laneUp"), g.laneUp)
                near("$name: $id words x on its side line", w.d("labelX"), g.labelX); near("$name: $id words y on its side line", w.d("labelY"), g.labelY)
                near("$name: $id words x", w.d("wordsX"), g.wordsX); near("$name: $id words y", w.d("wordsY"), g.wordsY)
            }
        }
    }

    @Test fun `a dry run's holders move nothing, the canvas is the same with them as without (F247)`() {
        val c = cases.first { it["tokens"] != null }
        val name = c["name"]!!.jsonPrimitive.content
        val plain = cases.first { it["name"]!!.jsonPrimitive.content == c["factory"]!!.jsonPrimitive.content }
        // The web's: the same frames, routes and words with the run as without it; and so the app's, which takes no run.
        assertEquals("$name: the web's frames", plain["frames"], c["frames"])
        assertEquals("$name: the web's lines", plain["edges"], c["edges"])
        assertEquals("$name: the web's Director's frame", plain["director"], c["director"])
        assertTrue("$name: a holder on many steps", c["tokens"]!!.jsonArray.size >= 10)
    }

    @Test fun `while a step is dragged the lines of the others stay as they stood`() {
        val (name, f, m) = drawn(cases.first { it["name"]!!.jsonPrimitive.content.startsWith("the big factory") })
        val id = f.nodes.first { it.type == "employee" }.id
        val held = GraphModel(f, drag = id to Offset(37f, 21f), draft = m.lines)
        var same = 0
        for (e in f.edges) {
            if (e.source == id || e.target == id) continue
            val was = m.lines[e.id] ?: continue; val now = held.lines[e.id] ?: continue
            // A line in a lane goes with its frame; the others keep their points while their ends stand still.
            if (was.first() == now.first() && was.last() == now.last() && m.routes.first { it.edge.id == e.id }.kind != EdgeKind.Loop && m.routes.first { it.edge.id == e.id }.kind != EdgeKind.Return) { assertEquals("$name: ${e.id}", was, now); same++ }
        }
        assertTrue("some lines were compared", same > 3)
    }

    @Test fun `Tidy gives the server's positions for every factory, whatever is closed`() {
        val layout = FakeApi.json("factory-layout")["cases"]!!.jsonArray.map { it.jsonObject }
        assertTrue(layout.size >= 10)
        for (c in layout) {
            val name = c["name"]!!.jsonPrimitive.content
            val f = CrundiJson.decodeFromJsonElement<Factory>(c["factory"]!!)
            val want = c["positions"]!!.jsonObject.mapValues { (_, p) -> Position(p.jsonObject.d("x")!!, p.jsonObject.d("y")!!) }
            assertEquals("$name: Tidy", want, FactoryEdit.layout(f).nodes.associate { it.id to it.position })
        }
        // A tidied factory tidied again stays where it is (the canvas's cases are tidied, some then closed).
        for (key in factories.keys) {
            val f = CrundiJson.decodeFromJsonElement<Factory>(factories[key]!!)
            assertEquals("$key: Tidy again", f.nodes.associate { it.id to it.position }, FactoryEdit.layout(f).nodes.associate { it.id to it.position })
        }
    }

    @Test fun `every lane, run and side line's words keep 8 inside their own frame, also with every frame closed`() {
        for (c in cases) {
            val (name, _, m) = drawn(c)
            val d = m.director?.rect ?: continue
            for (r in m.routes) {
                val g = m.geo.getValue(r.edge.id)
                for (x in listOfNotNull(g.laneX)) assertTrue("$name: ${r.edge.id}'s side line keeps 8 inside the Director's frame", x >= d.x + 8 - 0.01 && x <= d.r - 8 + 0.01)
                for (y in listOfNotNull(g.laneDown, g.laneUp)) assertTrue("$name: ${r.edge.id}'s runs keep inside the Director's frame", y >= d.y && y <= d.b)
                // A department's own lane: inside that frame, 8 from its border.
                val home = listOf(r.source, r.target).map { FactoryEdit.homeOf(m.deps, it) }.distinct().singleOrNull()?.ifEmpty { null }
                val fr = home?.let { m.frameOf(it) }?.takeIf { !it.closed }?.rect
                if (fr != null && g.laneX != null) {
                    assertTrue("$name: ${r.edge.id}'s lane keeps 8 inside $home's frame", g.laneX!! >= fr.x + 8 && g.laneX!! <= fr.r - 8)
                    for (y in listOfNotNull(g.laneDown, g.laneUp)) assertTrue("$name: ${r.edge.id}'s runs keep 8 inside $home's frame", y >= fr.y + 8 && y <= fr.b - 8)
                }
            }
        }
    }
}
