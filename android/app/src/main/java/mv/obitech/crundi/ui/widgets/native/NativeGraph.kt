package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsWidgetDimens
import mv.obitech.crundi.ui.ds.DsWidgetType
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.hoverable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlinx.serialization.json.JsonObject
import mv.obitech.crundi.ui.ds.dsFocusRing
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens

/** The graph (D6): laid out by NativeGraphLayout exactly as graph-layout.json, drawn as node cards over a canvas of edges. */
@Composable
internal fun NGraph(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val nodeItems = bound(c["nodes"], ctx) { (if (c["nodes"] is kotlinx.serialization.json.JsonArray) c.a("nodes").orEmpty() else NativeBind.items(c["nodes"], ctx)).take(60).mapNotNull { it as? JsonObject } }
    val edgeItems = bound(c["edges"], ctx) { (if (c["edges"] is kotlinx.serialization.json.JsonArray) c.a("edges").orEmpty() else NativeBind.items(c["edges"], ctx)).take(120).mapNotNull { it as? JsonObject } }
    val nodes = bound(nodeItems, ctx) {
        nodeItems.mapNotNull { o ->
            val id = o.s("id") ?: return@mapNotNull null
            GraphNodeIn(id, NativeBind.evalText(o["title"], ctx), NativeBind.evalText(o["sub"], ctx), o.s("tone")?.takeIf { it != "default" })
        }
    }
    val edges = remember(edgeItems) { edgeItems.mapNotNull { o -> GraphEdgeIn(o.s("from") ?: return@mapNotNull null, o.s("to") ?: return@mapNotNull null, o.s("label")) } }
    val direction = c.s("direction") ?: "lr"
    val g = remember(nodes, edges, direction) { NativeGraphLayout.layout(nodes, edges, direction) }
    if (g.nodes.isEmpty()) { Text(NativeWords.NOTHING, style = DsWidgetType.Text.copy(color = DsColors.T2), modifier = modifier); return }
    val byId = remember(nodes) { nodes.associateBy { it.id } }
    val rows = remember(nodeItems) { nodeItems.associateBy { it.s("id") } }
    val action = c["action"]
    val surface = LocalNativeSurface.current
    val measurer = rememberTextMeasurer()
    // Read out as the web's: the nodes' titles.
    val words = remember(g, nodes) { nodes.joinToString(", ") { it.title } }
    val fail = rememberActionFailure()
    Column(modifier, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
    Box(Modifier.horizontalScroll(rememberScrollState()).semantics { contentDescription = words }) {
        Box(Modifier.size(g.width.dp, g.height.dp)) {
            Canvas(Modifier.size(g.width.dp, g.height.dp)) {
                val w = DsWidgetDimens.EdgeW.toPx()
                val arrow = DsWidgetDimens.Arrow.toPx()
                for (e in g.edges) {
                    if (e.points.size < 2) continue
                    val pts = e.points.map { Offset(it.first.dp.toPx(), it.second.dp.toPx()) }
                    val p = Path().apply { moveTo(pts[0].x, pts[0].y); for (q in pts.drop(1)) lineTo(q.x, q.y) }
                    drawPath(p, DsColors.Line2, style = Stroke(w, join = StrokeJoin.Round))
                    val a = pts[pts.size - 2]; val b = pts.last()
                    val ang = atan2(b.y - a.y, b.x - a.x)
                    val head = Path().apply {
                        moveTo(b.x, b.y)
                        lineTo(b.x - arrow * cos(ang - 0.45f), b.y - arrow * sin(ang - 0.45f))
                        lineTo(b.x - arrow * cos(ang + 0.45f), b.y - arrow * sin(ang + 0.45f))
                        close()
                    }
                    drawPath(head, DsColors.T3)
                    val label = e.label?.takeIf { it.isNotEmpty() } ?: continue
                    // On the longest leg, at its middle, on the surface.
                    var best = 0; var len = -1f
                    for (i in 0 until pts.size - 1) { val d = (pts[i + 1] - pts[i]).getDistance(); if (d > len) { len = d; best = i } }
                    val mid = (pts[best] + pts[best + 1]) / 2f
                    val laid = measurer.measure(label, DsWidgetType.Meta.copy(fontSize = 11.sp, lineHeight = 16.sp), softWrap = false)
                    val tl = Offset(mid.x - laid.size.width / 2f, mid.y - laid.size.height / 2f)
                    drawRect(surface, tl - Offset(DsDimens.S05.toPx(), 0f), Size(laid.size.width + DsDimens.S1.toPx(), laid.size.height.toFloat()))
                    drawText(laid, topLeft = tl)
                }
            }
            for (n in g.nodes) {
                val node = byId[n.id] ?: continue
                val row = rows[n.id]
                val own = row?.get("action") ?: action
                key(n.id) { NGraphNode(node, n, if (own != null && row != null) ({ fail.press(rt, own, RowCtx(ctx, row, 0)) }) else null) }
            }
        }
    }
    fail.Line()
    }
}

@Composable
private fun key(id: String, content: @Composable () -> Unit) = androidx.compose.runtime.key(id) { content() }

/** A node: 120 to 180 by 40 (52 with a second line), --bg2, 1 px --line-2, radius 8; one that does something has hover --bg3 and the focus ring. */
@Composable
private fun NGraphNode(n: GraphNodeIn, at: GraphNodeOut, onPress: (() -> Unit)?) {
    val src = remember { MutableInteractionSource() }
    val hovered by src.collectIsHoveredAsState()
    val focused by src.collectIsFocusedAsState()
    val shape = androidx.compose.foundation.shape.RoundedCornerShape(DsWidgetDimens.NodeR)
    Row(
        Modifier.offset(at.x.dp, at.y.dp).size(at.w.dp, at.h.dp)
            .dsFocusRing(focused && onPress != null, shape)
            .background(if (hovered && onPress != null) DsColors.Bg3 else DsColors.Bg2, shape)
            .border(DsDimens.Hairline, DsColors.Line2, shape)
            .then(if (onPress != null) Modifier.hoverable(src).clickable(src, null, role = Role.Button, onClickLabel = n.title) { onPress() } else Modifier)
            .padding(horizontal = DsDimens.S3),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        if (n.tone != null) NDot(n.tone, size = DsDimens.Dot)
        Column {
            Text(n.title, style = DsWidgetType.NodeTitle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (n.sub.isNotEmpty()) Text(n.sub, style = DsWidgetType.NodeSub, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
