package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsWidgetType
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Matrix
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.serialization.json.JsonObject
import mv.obitech.crundi.ui.theme.DsColors

/**
 * The limited SVG (D7): our own small reader of the schema's elements and attributes, drawn on a Canvas with
 * token colours only. Anything else (an unknown element, a colour that is not a token) is left out, as the
 * server's lint has already refused it.
 */
internal object NativeSvg {
    data class El(val name: String, val attrs: Map<String, String>, val children: MutableList<El> = mutableListOf(), var text: String = "")
    data class Doc(val root: El, val vbX: Float, val vbY: Float, val vbW: Float, val vbH: Float)

    private val ATTR = Regex("([A-Za-z_:][-A-Za-z0-9_:.]*)\\s*=\\s*(\"([^\"]*)\"|'([^']*)')")
    private val ENTITIES = mapOf("&lt;" to "<", "&gt;" to ">", "&quot;" to "\"", "&apos;" to "'", "&amp;" to "&")

    private fun unescape(s: String): String { var t = s; for ((k, v) in ENTITIES) t = t.replace(k, v); return t }

    /** Reads [text] into a tree, or null when it is not one svg element. */
    fun parse(text: String): Doc? {
        val stack = ArrayDeque<El>()
        var root: El? = null
        var i = 0
        val n = text.length
        while (i < n) {
            val lt = text.indexOf('<', i)
            if (lt < 0) break
            if (lt > i) stack.lastOrNull()?.let { it.text += unescape(text.substring(i, lt)) }
            when {
                text.startsWith("<!--", lt) -> { i = text.indexOf("-->", lt).let { if (it < 0) n else it + 3 }; continue }
                text.startsWith("<?", lt) || text.startsWith("<!", lt) -> { i = text.indexOf('>', lt).let { if (it < 0) n else it + 1 }; continue }
            }
            val gt = text.indexOf('>', lt)
            if (gt < 0) break
            val body = text.substring(lt + 1, gt)
            i = gt + 1
            if (body.startsWith("/")) { if (stack.isNotEmpty()) stack.removeLast(); continue }
            val selfClose = body.endsWith("/")
            val inner = if (selfClose) body.dropLast(1) else body
            val name = inner.trim().substringBefore(' ').substringBefore('\n').substringBefore('\t').substringBefore('\r').lowercase()
            val attrs = ATTR.findAll(inner.drop(name.length)).associate { m -> m.groupValues[1] to unescape(m.groupValues[3].ifEmpty { m.groupValues[4] }) }
            val el = El(name, attrs)
            if (stack.isEmpty()) { if (root == null && name == "svg") root = el else if (root == null) return null } else stack.last().children += el
            if (!selfClose) stack.addLast(el)
        }
        val r = root ?: return null
        val vb = r.attrs["viewBox"]?.trim()?.split(Regex("[\\s,]+"))?.mapNotNull { it.toFloatOrNull() }
        val w = r.attrs["width"]?.toFloatOrNull()
        val h = r.attrs["height"]?.toFloatOrNull()
        return if (vb != null && vb.size == 4 && vb[2] > 0 && vb[3] > 0) Doc(r, vb[0], vb[1], vb[2], vb[3])
        else if (w != null && h != null && w > 0 && h > 0) Doc(r, 0f, 0f, w, h)
        else Doc(r, 0f, 0f, 300f, 150f)
    }

    /** A token name (or none, currentColor) as a colour; anything else is null (not drawn). */
    fun paint(v: String?): Color? = when (v?.trim()) {
        null, "", "none" -> null
        "currentColor" -> DsColors.T1
        else -> tokenColor(v.trim())
    }

    fun numbers(s: String?): List<Float> = s?.trim()?.split(Regex("[\\s,]+"))?.mapNotNull { it.toFloatOrNull() }.orEmpty()

    /** One step of a transform list: translate, scale, rotate or matrix, applied in the order written. */
    data class Step(val kind: String, val a: List<Float>)

    fun transform(s: String?): List<Step>? {
        if (s.isNullOrBlank()) return null
        return Regex("(translate|scale|rotate|matrix)\\s*\\(([^)]*)\\)").findAll(s).map { Step(it.groupValues[1], numbers(it.groupValues[2])) }.toList().takeIf { it.isNotEmpty() }
    }

    private fun androidx.compose.ui.graphics.drawscope.DrawTransform.apply(steps: List<Step>) {
        for ((kind, a) in steps) when (kind) {
            "translate" -> translate(a.getOrElse(0) { 0f }, a.getOrElse(1) { 0f })
            "scale" -> scale(a.getOrElse(0) { 1f }, a.getOrElse(1) { a.getOrElse(0) { 1f } }, Offset.Zero)
            "rotate" -> rotate(a.getOrElse(0) { 0f }, Offset(a.getOrElse(1) { 0f }, a.getOrElse(2) { 0f }))
            "matrix" -> if (a.size == 6) transform(Matrix().apply {
                // SVG's matrix(a b c d e f): x' = a x + c y + e, y' = b x + d y + f.
                values[Matrix.ScaleX] = a[0]; values[Matrix.SkewY] = a[1]; values[Matrix.SkewX] = a[2]
                values[Matrix.ScaleY] = a[3]; values[Matrix.TranslateX] = a[4]; values[Matrix.TranslateY] = a[5]
            })
        }
    }

    private val INHERITED = setOf("fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "fill-opacity", "stroke-opacity", "font-size", "font-weight", "text-anchor", "dominant-baseline", "fill-rule")

    fun draw(scope: DrawScope, doc: Doc, measurer: TextMeasurer) = with(scope) {
        val k = size.width / doc.vbW
        withTransform({ scale(k, k, Offset.Zero); translate(-doc.vbX, -doc.vbY) }) {
            drawEl(doc.root, mapOf("fill" to "t1"), 1f, measurer)
        }
    }

    private fun DrawScope.drawEl(e: El, inherited: Map<String, String>, opacity: Float, measurer: TextMeasurer) {
        val style = inherited + e.attrs.filterKeys { it in INHERITED }
        val op = opacity * (e.attrs["opacity"]?.toFloatOrNull()?.coerceIn(0f, 1f) ?: 1f)
        val m = transform(e.attrs["transform"])
        val body: DrawScope.() -> Unit = {
            when (e.name) {
                "svg", "g" -> for (c in e.children) drawEl(c, style, op, measurer)
                "text" -> drawSvgText(e, style, op, measurer)
                "title", "desc", "tspan" -> Unit
                else -> shape(e)?.let { p -> paintShape(p, style, op) }
            }
        }
        if (m != null) withTransform({ apply(m) }) { body() } else body()
    }

    private fun f(e: El, a: String, d: Float = 0f) = e.attrs[a]?.toFloatOrNull() ?: d

    fun shape(e: El): Path? = when (e.name) {
        "path" -> e.attrs["d"]?.let { d -> runCatching { PathParser().parsePathString(d).toPath() }.getOrNull() }
        "rect" -> {
            val w = f(e, "width"); val h = f(e, "height")
            if (w <= 0 || h <= 0) null else Path().apply {
                val rx = e.attrs["rx"]?.toFloatOrNull() ?: e.attrs["ry"]?.toFloatOrNull() ?: 0f
                val ry = e.attrs["ry"]?.toFloatOrNull() ?: rx
                addRoundRect(RoundRect(Rect(f(e, "x"), f(e, "y"), f(e, "x") + w, f(e, "y") + h), CornerRadius(minOf(rx, w / 2), minOf(ry, h / 2))))
            }
        }
        "circle" -> f(e, "r").takeIf { it > 0 }?.let { r -> Path().apply { addOval(Rect(Offset(f(e, "cx"), f(e, "cy")), r)) } }
        "ellipse" -> { val rx = f(e, "rx"); val ry = f(e, "ry"); if (rx <= 0 || ry <= 0) null else Path().apply { addOval(Rect(f(e, "cx") - rx, f(e, "cy") - ry, f(e, "cx") + rx, f(e, "cy") + ry)) } }
        "line" -> Path().apply { moveTo(f(e, "x1"), f(e, "y1")); lineTo(f(e, "x2"), f(e, "y2")) }
        "polyline", "polygon" -> {
            val p = numbers(e.attrs["points"])
            if (p.size < 4) null else Path().apply {
                moveTo(p[0], p[1])
                var i = 2
                while (i + 1 < p.size) { lineTo(p[i], p[i + 1]); i += 2 }
                if (e.name == "polygon") close()
            }
        }
        else -> null
    }

    private fun DrawScope.paintShape(p: Path, s: Map<String, String>, op: Float) {
        if (s["fill-rule"] == "evenodd") p.fillType = PathFillType.EvenOdd
        paint(s["fill"])?.let { c -> drawPath(p, c, alpha = op * (s["fill-opacity"]?.toFloatOrNull()?.coerceIn(0f, 1f) ?: 1f), style = Fill) }
        paint(s["stroke"])?.let { c ->
            val dash = numbers(s["stroke-dasharray"]).filter { it >= 0 }.takeIf { it.isNotEmpty() && it.any { v -> v > 0 } }
            drawPath(
                p, c, alpha = op * (s["stroke-opacity"]?.toFloatOrNull()?.coerceIn(0f, 1f) ?: 1f),
                style = Stroke(
                    width = s["stroke-width"]?.toFloatOrNull() ?: 1f,
                    cap = when (s["stroke-linecap"]) { "round" -> StrokeCap.Round; "square" -> StrokeCap.Square; else -> StrokeCap.Butt },
                    join = when (s["stroke-linejoin"]) { "round" -> StrokeJoin.Round; "bevel" -> StrokeJoin.Bevel; else -> StrokeJoin.Miter },
                    pathEffect = dash?.let { d -> PathEffect.dashPathEffect((if (d.size % 2 == 1) d + d else d).toFloatArray()) },
                ),
            )
        }
    }

    private fun DrawScope.drawSvgText(e: El, s: Map<String, String>, op: Float, measurer: TextMeasurer) {
        val words = (e.text + e.children.filter { it.name == "tspan" }.joinToString("") { it.text }).trim()
        if (words.isEmpty()) return
        val c = paint(s["fill"]) ?: return
        // Text is 12 or 13 (the schema's sizes) in the drawing's units, so it scales with it.
        val px = (s["font-size"]?.toFloatOrNull() ?: 13f).let { if (it <= 12.5f) 12f else 13f }
        val weight = (s["font-weight"] ?: "400").let { it == "bold" || (it.toIntOrNull() ?: 400) >= 500 }
        // The measurer works in pixels: one drawing unit a pixel here, then the canvas's scale makes it k.
        val style = DsWidgetType.Text.copy(color = c, fontSize = (px / (density * fontScale)).sp, lineHeight = (px * 1.5f / (density * fontScale)).sp, fontWeight = if (weight) FontWeight.Medium else FontWeight.Normal)
        val laid = measurer.measure(words, style, softWrap = false)
        val w = laid.size.width.toFloat(); val h = laid.size.height.toFloat()
        val x = f(e, "x") - when (s["text-anchor"]) { "middle" -> w / 2; "end" -> w; else -> 0f }
        val baseline = laid.firstBaseline
        val y = f(e, "y") - when (s["dominant-baseline"]) { "middle", "central" -> h / 2; "hanging", "text-before-edge" -> 0f; else -> baseline }
        drawText(laid, topLeft = Offset(x, y), alpha = op)
    }
}

@Composable
internal fun NSvg(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    // As the web's: the markup itself, or a path naming it.
    val raw = c.s("svg").orEmpty()
    val text = if (raw.trim().startsWith("<")) raw else bound(raw, ctx) { (NativeBind.readPath(raw, ctx) as? kotlinx.serialization.json.JsonPrimitive)?.content.orEmpty() }
    val doc = remember(text) { NativeSvg.parse(text) }
    val alt = boundText(c["alt"], ctx)
    val measurer = rememberTextMeasurer()
    // A drawing that cannot be read draws nothing, as on the web (the lint refuses it before it is saved).
    if (doc == null) return
    val w = c.n("width")?.coerceIn(24.0, 960.0)
    Box(modifier) {
        Canvas(
            Modifier.then(if (w != null) Modifier.widthIn(max = w.dp) else Modifier).fillMaxWidth()
                .aspectRatio(doc.vbW / doc.vbH)
                .semantics { contentDescription = alt },
        ) { NativeSvg.draw(this, doc, measurer) }
    }
}
