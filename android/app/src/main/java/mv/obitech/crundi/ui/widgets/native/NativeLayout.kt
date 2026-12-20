package mv.obitech.crundi.ui.widgets.native

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.layout.IntrinsicMeasureScope
import androidx.compose.ui.layout.IntrinsicMeasurable
import androidx.compose.ui.layout.MeasureResult
import androidx.compose.ui.layout.Measurable
import androidx.compose.ui.layout.MeasureScope
import androidx.compose.ui.layout.MeasurePolicy
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/*
 * Layout at two levels (build spec 6, 4.2): the width classes, resolved by the width of a component's own
 * container (never the window), and the defaults that need no option. A port of the server's reference
 * (src/widget-native.js: widthClass, resolveResponsive, gridColumns, splitStacked, tableAsList, chartHeight,
 * metricSize), held to it by scripts/fixtures/native-widgets/layout.json. Widths are dp, the web's CSS px.
 */

enum class WidthClass(val key: String) { Narrow("narrow"), Medium("medium"), Wide("wide") }

object NativeLayout {
    const val MEDIUM = 480
    const val WIDE = 900
    private val CLASSES = listOf("narrow", "medium", "wide")

    fun widthClass(w: Float): WidthClass = if (w < MEDIUM) WidthClass.Narrow else if (w < WIDE) WidthClass.Medium else WidthClass.Wide

    fun isResponsive(v: JsonElement?): Boolean = v is JsonObject && v.isNotEmpty() && v.keys.all { it in CLASSES }

    /** A responsive value for a class: its own, else the next wider one given, else the next narrower. */
    fun resolve(v: JsonElement?, cls: WidthClass): JsonElement? {
        if (!isResponsive(v)) return v
        val o = v as JsonObject
        val i = cls.ordinal
        for (j in i until 3) if (o.containsKey(CLASSES[j])) return o[CLASSES[j]]
        for (j in i - 1 downTo 0) if (o.containsKey(CLASSES[j])) return o[CLASSES[j]]
        return null
    }

    fun resolveNumber(v: JsonElement?, cls: WidthClass): Double? = (resolve(v, cls) as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull
    fun resolveString(v: JsonElement?, cls: WidthClass): String? = (resolve(v, cls) as? JsonPrimitive)?.takeIf { it.isString }?.content
    fun resolveBool(v: JsonElement?, cls: WidthClass): Boolean? = (resolve(v, cls) as? JsonPrimitive)?.takeIf { !it.isString }?.content?.toBooleanStrictOrNull()

    /** How many columns a grid this wide has: its columns for the class, else auto-fit at least [min] wide. */
    fun gridColumns(width: Float, columns: JsonElement? = null, min: Double = 140.0, gap: JsonElement? = null, count: Int? = null): Int {
        val cls = widthClass(width)
        // Columns given per width with none for narrow: a narrow grid auto-fits at its min (owner, 20 Dec).
        val c = if (cls == WidthClass.Narrow && columns is kotlinx.serialization.json.JsonObject && !columns.containsKey("narrow")) null else resolveNumber(columns, cls)
        val g = resolveNumber(gap, cls) ?: 8.0
        if (c != null) return c.toInt()
        var n = max(1, floor((width + g) / (min + g)).toInt())
        if (count != null && count > 0) n = min(n, count)
        return n
    }

    fun splitStacked(width: Float, stackBelow: Double = 600.0): Boolean = width < stackBelow

    fun tableAsList(width: Float, columnsShown: Int, narrowAs: String = "list"): Boolean =
        narrowAs == "list" && widthClass(width) == WidthClass.Narrow && columnsShown > 3

    /** A chart's height: sm 96, md 140 (120 under 480), lg 220, or the figure; none given is sm under 360. */
    fun chartHeight(width: Float, height: JsonElement? = null): Int {
        val h = resolve(height, widthClass(width))
        if (h is JsonPrimitive && !h.isString) h.doubleOrNull?.let { return it.toInt() }
        val k = h.str() ?: if (width < 360) "sm" else "md"
        return when (k) { "sm" -> 96; "lg" -> 220; else -> if (width < 480) 120 else 140 }
    }

    /** A metric's size: its own for the class, else sm in a narrow grid, else md. */
    fun metricSize(size: JsonElement?, width: Float, inGrid: Boolean = false): String {
        resolveString(size, widthClass(width))?.takeIf { it.isNotEmpty() }?.let { return it }
        return if (inGrid && widthClass(width) == WidthClass.Narrow) "sm" else "md"
    }

    /** A gap option, on the scale (0 to 32), resolved for the class. */
    fun gap(v: JsonElement?, cls: WidthClass, default: Int): Dp = (resolveNumber(v, cls)?.toInt() ?: default).coerceIn(0, 32).dp
}

/** The width class of the container a component sits in, and its width in dp. */
data class NativeBox(val width: Float, val cls: WidthClass)

internal val LocalNativeBox = compositionLocalOf { NativeBox(390f, WidthClass.Narrow) }

/**
 * Gives [content] the width class of its own container (4.2: each layout component picks its class from its own
 * constraints): a Layout reads constraints.maxWidth in dp when it is measured, and a different width is one more
 * composition. It starts from the parent's width (nearly always its own), so the first frame is right. Not a
 * SubcomposeLayout, so a grid may ask its children's intrinsic heights.
 */
@Composable
internal fun NativeMeasured(modifier: Modifier = Modifier, content: @Composable (NativeBox) -> Unit) {
    val parent = LocalNativeBox.current
    val width = remember { mutableFloatStateOf(parent.width) }
    val w = width.floatValue
    val box = remember(w) { NativeBox(w, NativeLayout.widthClass(w)) }
    val policy = remember(width) { MeasuredPolicy(width) }
    Layout(content = { CompositionLocalProvider(LocalNativeBox provides box) { content(box) } }, modifier = modifier, measurePolicy = policy)
}

/**
 * Measures its children in its own constraints and keeps the width it was given. Only a real measure writes the
 * width: an intrinsic question (a grid asking its cells' heights) goes straight to the children and writes nothing,
 * or every question would ask for one more composition and the next measure again.
 */
private class MeasuredPolicy(private val width: androidx.compose.runtime.MutableFloatState) : MeasurePolicy {
    override fun MeasureScope.measure(measurables: List<Measurable>, constraints: Constraints): MeasureResult {
        if (constraints.hasBoundedWidth && !isLookingAhead) {
            val dp = kotlin.math.floor(constraints.maxWidth.toDp().value)
            if (dp != width.floatValue) width.floatValue = dp
        }
        val inner = constraints.copy(minWidth = 0, minHeight = 0)
        val ps = measurables.map { it.measure(inner) }
        val lw = (ps.maxOfOrNull { it.width } ?: 0).coerceIn(constraints.minWidth, constraints.maxWidth)
        val lh = (ps.maxOfOrNull { it.height } ?: 0).coerceIn(constraints.minHeight, constraints.maxHeight)
        return layout(lw, lh) { for (p in ps) p.placeRelative(0, 0) }
    }

    override fun IntrinsicMeasureScope.minIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int) = measurables.maxOfOrNull { it.minIntrinsicHeight(width) } ?: 0
    override fun IntrinsicMeasureScope.maxIntrinsicHeight(measurables: List<IntrinsicMeasurable>, width: Int) = measurables.maxOfOrNull { it.maxIntrinsicHeight(width) } ?: 0
    override fun IntrinsicMeasureScope.minIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int) = measurables.maxOfOrNull { it.minIntrinsicWidth(height) } ?: 0
    override fun IntrinsicMeasureScope.maxIntrinsicWidth(measurables: List<IntrinsicMeasurable>, height: Int) = measurables.maxOfOrNull { it.maxIntrinsicWidth(height) } ?: 0
}
