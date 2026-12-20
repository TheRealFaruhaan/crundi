package mv.obitech.crundi.ui.widgets.native

import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/*
 * The graph's layout (build spec 6, D6), the same on every client: a port of layoutGraph in src/widget-native.js,
 * held to it position for position by scripts/fixtures/native-widgets/graph-layout.json. Longest-path layers
 * (back edges, found by a depth-first walk in input order, left out), one barycentre pass down and one up, ties
 * by input order; layers 48 apart, nodes 16 apart, each layer centred on the widest. Pure.
 */

data class GraphNodeIn(val id: String, val title: String = "", val sub: String = "", val tone: String? = null)
data class GraphEdgeIn(val from: String, val to: String, val label: String? = null)

data class GraphNodeOut(val id: String, val x: Int, val y: Int, val w: Int, val h: Int, val layer: Int)
data class GraphEdgeOut(val from: String, val to: String, val label: String?, val points: List<Pair<Double, Double>>)
data class GraphLayout(val width: Int, val height: Int, val nodes: List<GraphNodeOut>, val edges: List<GraphEdgeOut>)

object NativeGraphLayout {
    const val LAYER_GAP = 48
    const val NODE_GAP = 16
    const val ELBOW = 24

    /** A node's size: 120 to 180 wide by its longer line (7 a character, rounded up to 4), 40 high, 52 with a second line. */
    fun nodeSize(n: GraphNodeIn): Pair<Int, Int> {
        val dot = if (n.tone != null && n.tone != "default") 14 else 0
        val len = max(n.title.codePointCount(0, n.title.length), n.sub.codePointCount(0, n.sub.length))
        val w = min(180, max(120, (ceil((24 + dot + 7 * len) / 4.0) * 4).toInt()))
        return w to if (n.sub.isNotEmpty()) 52 else 40
    }

    private class Node(val id: String, val idx: Int, val w: Int, val h: Int) {
        var layer = 0
        var x = 0
        var y = 0
        val out = ArrayList<Edge>()
        val inn = ArrayList<Edge>()
    }

    private class Edge(val a: Node, val b: Node, val label: String?) { var back = false }

    fun layout(nodes: List<GraphNodeIn>, edges: List<GraphEdgeIn>, direction: String = "lr"): GraphLayout {
        val list = ArrayList<Node>()
        val byId = HashMap<String, Node>()
        for (n in nodes) {
            if (byId.containsKey(n.id)) continue
            val (w, h) = nodeSize(n)
            val node = Node(n.id, list.size, w, h)
            byId[n.id] = node
            list += node
        }
        val es = ArrayList<Edge>()
        for (e in edges) {
            val a = byId[e.from] ?: continue
            val b = byId[e.to] ?: continue
            if (a === b) continue
            es += Edge(a, b, e.label)
        }
        for (e in es) e.a.out += e
        // Back edges: a depth-first walk from each node in input order, out-edges in input order.
        val mark = HashMap<Node, Int>()
        for (start in list) {
            if (mark[start] != null) continue
            val stack = ArrayList<Pair<Node, IntArray>>()
            stack += start to intArrayOf(0)
            mark[start] = 1
            while (stack.isNotEmpty()) {
                val (n, i) = stack.last()
                if (i[0] >= n.out.size) { mark[n] = 2; stack.removeAt(stack.size - 1); continue }
                val e = n.out[i[0]++]
                val m = mark[e.b]
                if (m == 1) e.back = true
                else if (m == null) { mark[e.b] = 1; stack += e.b to intArrayOf(0) }
            }
        }
        for (e in es) if (!e.back) e.b.inn += e
        // Longest-path layers, in topological order.
        val indeg = HashMap<Node, Int>()
        for (n in list) indeg[n] = n.inn.size
        val queue = ArrayList(list.filter { indeg[it] == 0 })
        var qi = 0
        while (qi < queue.size) {
            val u = queue[qi++]
            for (e in u.out) {
                if (e.back) continue
                e.b.layer = max(e.b.layer, u.layer + 1)
                indeg[e.b] = indeg[e.b]!! - 1
                if (indeg[e.b] == 0) queue += e.b
            }
        }
        val layerCount = list.fold(0) { m, n -> max(m, n.layer + 1) }
        val layers = List(layerCount) { ArrayList<Node>() }
        for (n in list) layers[n.layer] += n
        val pos = HashMap<Node, Int>()
        fun setPos(layer: List<Node>) = layer.forEachIndexed { i, n -> pos[n] = i }
        layers.forEach(::setPos)
        fun order(layer: ArrayList<Node>, neighbours: (Node) -> List<Node>) {
            val bary = HashMap<Node, Double>()
            for (n in layer) {
                val ns = neighbours(n)
                bary[n] = if (ns.isNotEmpty()) ns.sumOf { pos[it]!!.toDouble() } / ns.size else pos[n]!!.toDouble()
            }
            layer.sortWith { x, y -> val d = bary[x]!! - bary[y]!!; if (d != 0.0) (if (d < 0) -1 else 1) else x.idx - y.idx }
            setPos(layer)
        }
        for (l in 1 until layerCount) order(layers[l]) { n -> n.inn.map { it.a } }
        for (l in layerCount - 2 downTo 0) order(layers[l]) { n -> n.out.filter { !it.back }.map { it.b } }
        // Positions.
        val lr = direction != "tb"
        var width: Int
        var height: Int
        if (lr) {
            val spans = layers.map { L -> L.sumOf { it.h } + NODE_GAP * max(0, L.size - 1) }
            height = max(0, spans.maxOrNull() ?: 0)
            var x = 0
            layers.forEachIndexed { l, L ->
                val lw = L.maxOf { it.w }
                var y = floor((height - spans[l]) / 2.0).toInt()
                for (n in L) { n.x = x + floor((lw - n.w) / 2.0).toInt(); n.y = y; y += n.h + NODE_GAP }
                x += lw + LAYER_GAP
            }
            width = if (layerCount > 0) x - LAYER_GAP else 0
        } else {
            val spans = layers.map { L -> L.sumOf { it.w } + NODE_GAP * max(0, L.size - 1) }
            width = max(0, spans.maxOrNull() ?: 0)
            var y = 0
            layers.forEachIndexed { l, L ->
                val lh = L.maxOf { it.h }
                var x = floor((width - spans[l]) / 2.0).toInt()
                for (n in L) { n.x = x; n.y = y + floor((lh - n.h) / 2.0).toInt(); x += n.w + NODE_GAP }
                y += lh + LAYER_GAP
            }
            height = if (layerCount > 0) y - LAYER_GAP else 0
        }
        // Edges: forward ones with one elbow in the gap before the target; the rest straight.
        fun route(a: Node, b: Node): List<Pair<Double, Double>> {
            if (b.layer > a.layer) {
                if (lr) {
                    val s = (a.x + a.w).toDouble() to a.y + a.h / 2.0
                    val t = b.x.toDouble() to b.y + b.h / 2.0
                    if (s.second == t.second) return listOf(s, t)
                    val mx = t.first - ELBOW
                    return listOf(s, mx to s.second, mx to t.second, t)
                }
                val s = a.x + a.w / 2.0 to (a.y + a.h).toDouble()
                val t = b.x + b.w / 2.0 to b.y.toDouble()
                if (s.first == t.first) return listOf(s, t)
                val my = t.second - ELBOW
                return listOf(s, s.first to my, t.first to my, t)
            }
            if (b.layer < a.layer) return route(b, a).reversed()
            if (lr) {
                val down = a.y < b.y
                return listOf(a.x + a.w / 2.0 to (if (down) a.y + a.h else a.y).toDouble(), b.x + b.w / 2.0 to (if (down) b.y else b.y + b.h).toDouble())
            }
            val right = a.x < b.x
            return listOf((if (right) a.x + a.w else a.x).toDouble() to a.y + a.h / 2.0, (if (right) b.x else b.x + b.w).toDouble() to b.y + b.h / 2.0)
        }
        return GraphLayout(
            width, height,
            list.map { GraphNodeOut(it.id, it.x, it.y, it.w, it.h, it.layer) },
            es.map { GraphEdgeOut(it.a.id, it.b.id, it.label, route(it.a, it.b)) },
        )
    }
}
