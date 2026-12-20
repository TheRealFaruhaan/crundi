package mv.obitech.crundi.ui.widgets.native

import java.time.ZoneId
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import mv.obitech.crundi.ui.panels.WidgetFormat

/*
 * Data binding for native widgets (build spec 6, 4.3): paths, templates, values, literals, conditions and tones.
 * A port of the server's reference (src/widget-native.js: readPath, renderTemplate, evalValue, evalLiteral,
 * evalText, truthy, evalCond, resolveTone), held to it case for case by scripts/fixtures/native-widgets/bind.json;
 * the formats are A1's WidgetFormat, held by formats.json. Pure: no I/O and no Compose.
 *
 * "Missing" (the reference's undefined) is Kotlin's null; a JSON null is JsonNull. Both show as "–".
 */

/**
 * What a path is read against: the sources' values and errors, the store (with the manifest's defaults for keys
 * never saved), local state, and inside a template the row and its index. The renderer's own implementation
 * reads each source, store key and state key from its own Compose State, so a read is tracked per key.
 */
interface BindCtx {
    /** The time the view was drawn (never ticking). Read only by a time format or the path "now". */
    val now: Long
    val zone: ZoneId
    val row: JsonElement? get() = null
    val index: Int? get() = null
    fun source(name: String): JsonElement?
    fun sourceError(name: String): String?
    /** A store key's saved value, or its default when it was never saved; null when neither. */
    fun store(key: String): JsonElement?
    fun state(key: String): JsonElement?
    /** The whole local state (the bare path "state"). */
    fun stateAll(): JsonElement? = null
}

/** A context with [row] and [index] over another (a list's, a table's or a grid's item template). */
class RowCtx(private val base: BindCtx, override val row: JsonElement?, override val index: Int?) : BindCtx by base {
    override val now: Long get() = base.now
    override val zone: ZoneId get() = base.zone
    // Equal for the same row of the same list, so what is worked out from it is kept between compositions.
    override fun equals(other: Any?) = other is RowCtx && other.base === base && other.row == row && other.index == index
    override fun hashCode() = (System.identityHashCode(base) * 31 + (row?.hashCode() ?: 0)) * 31 + (index ?: -1)
}

/** A context made of plain JSON (the fixtures; a chip face drawn from what a host already has). */
class JsonCtx(
    private val data: Map<String, JsonElement?> = emptyMap(),
    private val errors: Map<String, String> = emptyMap(),
    private val storeObj: JsonObject = JsonObject(emptyMap()),
    private val storeDefaults: JsonObject = JsonObject(emptyMap()),
    private val stateObj: JsonObject = JsonObject(emptyMap()),
    override val now: Long = 0,
    override val zone: ZoneId = ZoneId.of("UTC"),
    override val row: JsonElement? = null,
    override val index: Int? = null,
) : BindCtx {
    override fun source(name: String) = data[name]
    override fun sourceError(name: String) = errors[name]
    override fun store(key: String): JsonElement? = if (storeObj.containsKey(key)) storeObj[key] else storeDefaults[key]
    override fun state(key: String): JsonElement? = stateObj[key]
    override fun stateAll(): JsonElement = stateObj
}

object NativeBind {
    private val TEMPLATE = Regex("""\{\{\s*([^{}|]*?)\s*(?:\|\s*([A-Za-z0-9]*)\s*)?\}\}""")
    private val DATE_LITERAL = Regex("""^\d{4}-\d{2}(?:-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?)?$""")
    private val NUMBER = Regex("""^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$""")
    private val TIME_FORMATS = setOf("ago", "time", "date", "datetime")
    private val COND_OPS = listOf("eq", "ne", "gt", "gte", "lt", "lte", "in", "empty")

    fun parsePath(p: String): List<Any>? = WidgetFormat.parsePath(p)

    private fun step(base: JsonElement?, key: Any): JsonElement? = when {
        base == null || base == JsonNull -> null
        key is Int -> when (base) {
            is JsonArray -> base.getOrNull(if (key < 0) base.size + key else key)
            is JsonObject -> base[key.toString()]
            else -> null
        }
        base is JsonArray -> if (key == "length") JsonPrimitive(base.size) else null
        base is JsonPrimitive && base.isString -> if (key == "length") JsonPrimitive(base.content.length) else null
        base is JsonObject -> base[key as String]
        else -> null
    }

    /** Reads a path (4.3): <source>.<a>.<b>[0], store.<key>, state.<key>, row.<key>, index, error.<source>, now. */
    fun readPath(p: String?, ctx: BindCtx): JsonElement? {
        if (p == null) return null
        val parts = parsePath(p) ?: return null
        val root = parts[0] as? String ?: return null
        val rest = parts.subList(1, parts.size)
        var base: JsonElement?
        when (root) {
            "now" -> return if (rest.isEmpty()) JsonPrimitive(ctx.now) else null
            "index" -> return if (rest.isEmpty()) ctx.index?.let { JsonPrimitive(it) } else null
            "row" -> base = ctx.row
            "state" -> {
                if (rest.isEmpty()) return ctx.stateAll()
                base = ctx.state(rest[0].toString())
                for (k in rest.drop(1)) base = step(base, k)
                return base
            }
            "store" -> {
                if (rest.isEmpty()) return null
                base = ctx.store(rest[0].toString())
                for (k in rest.drop(1)) base = step(base, k)
                return base
            }
            "error" -> {
                if (rest.size != 1) return null
                return ctx.sourceError(rest[0].toString())?.takeIf { it.isNotEmpty() }?.let { JsonPrimitive(it) }
            }
            else -> base = ctx.source(root)
        }
        for (k in rest) base = step(base, k)
        return base
    }

    fun format(v: JsonElement?, fmt: String, ctx: BindCtx, empty: String = "–"): String =
        WidgetFormat.format(v, fmt, if (fmt in TIME_FORMATS) ctx.now else 0L, ctx.zone, empty)

    /** Fills a template's {{path|format}} parts as text (never markup). A missing value is "–" ([empty] in a payload). */
    fun renderTemplate(str: String, ctx: BindCtx, empty: String = "–"): String =
        TEMPLATE.replace(str) { m -> format(readPath(m.groupValues[1].trim(), ctx), m.groupValues[2], ctx, empty) }

    private val WHOLE_TEMPLATE = Regex("""^\{\{\s*([^{}|]*?)\s*(?:\|\s*([A-Za-z0-9]*)\s*)?\}\}$""")

    fun isDateLiteral(v: String) = DATE_LITERAL.matches(v)

    /** A "value" field: a literal (a number, true or false, null, a date), a path, a template (text) or { bind }. */
    fun evalValue(v: JsonElement?, ctx: BindCtx): JsonElement? = when {
        v == null -> null
        v == JsonNull -> JsonNull
        v is JsonPrimitive && !v.isString -> v
        v is JsonPrimitive -> if (v.content.contains("{{")) JsonPrimitive(renderTemplate(v.content, ctx)) else if (isDateLiteral(v.content)) v else readPath(v.content, ctx)
        v is JsonObject && (v["bind"] as? JsonPrimitive)?.isString == true -> readPath(v["bind"]!!.jsonContent(), ctx)
        else -> null
    }

    /**
     * A "literal" (set's value, emit's payload, run's params, a write's values): JSON as written, its {{ }} strings
     * filled. "–" is for display only (design system, "A missing value in an action's payload"): one {{path}} alone
     * keeps its value's type and is null when missing (with a format, the formatted words, or null); {{ }} among
     * other words fill a missing value with "".
     */
    fun evalLiteral(v: JsonElement?, ctx: BindCtx): JsonElement? = when (v) {
        null -> null
        is JsonPrimitive -> if (v.isString && v.content.contains("{{")) {
            val whole = WHOLE_TEMPLATE.matchEntire(v.content)
            if (whole != null) {
                val got = readPath(whole.groupValues[1], ctx)
                if (got == null || got == JsonNull) JsonNull
                else if (whole.groupValues[2].isNotEmpty()) JsonPrimitive(format(got, whole.groupValues[2], ctx, ""))
                else got
            } else JsonPrimitive(renderTemplate(v.content, ctx, ""))
        } else v
        is JsonArray -> JsonArray(v.map { evalLiteral(it, ctx) ?: JsonNull })
        is JsonObject -> JsonObject(v.mapValues { (_, x) -> evalLiteral(x, ctx) ?: JsonNull })
        else -> v
    }

    /** Words an action sends (a prompt's text, a command's or a line's words): {{ }} filled, a missing value as "". */
    fun evalPayloadText(v: JsonElement?, ctx: BindCtx): String = when {
        v == null || v == JsonNull -> ""
        v is JsonPrimitive && v.isString -> if (v.content.contains("{{")) renderTemplate(v.content, ctx, "") else v.content
        v is JsonPrimitive -> WidgetFormat.toText(v, "")
        else -> v.toString()
    }

    /** A "text" field as the words shown. */
    fun evalText(v: JsonElement?, ctx: BindCtx): String = when {
        v == null || v == JsonNull -> ""
        v is JsonPrimitive && v.isString -> if (v.content.contains("{{")) renderTemplate(v.content, ctx) else v.content
        v is JsonPrimitive -> WidgetFormat.toText(v)
        v is JsonObject && (v["bind"] as? JsonPrimitive)?.isString == true -> {
            val fmt = (v["format"] as? JsonPrimitive)?.contentOrNull.orEmpty()
            val empty = v["empty"]?.let { e -> if (e is JsonPrimitive) e.content else e.toString() } ?: "–"
            format(readPath(v["bind"]!!.jsonContent(), ctx), fmt, ctx, empty)
        }
        else -> ""
    }

    private fun isEmptyValue(x: JsonElement?): Boolean = when (x) {
        null, JsonNull -> true
        is JsonPrimitive -> x.isString && x.content.isEmpty()
        is JsonArray -> x.isEmpty()
        is JsonObject -> x.isEmpty()
    }

    /** Truthy: anything but missing, null, false, 0, NaN, "" and an empty list. */
    fun truthy(x: JsonElement?): Boolean = when (x) {
        null, JsonNull -> false
        is JsonArray -> x.isNotEmpty()
        is JsonObject -> true
        is JsonPrimitive -> when {
            x.isString -> x.content.isNotEmpty()
            x.booleanOrNull != null -> x.booleanOrNull!!
            else -> x.doubleOrNull.let { it != null && it != 0.0 && !it.isNaN() }
        }
    }

    /** JS truthiness of a literal (empty's operand): like [truthy], but an empty list is true. */
    private fun jsTruthy(x: JsonElement?): Boolean = if (x is JsonArray) true else truthy(x)

    private fun isNum(x: JsonElement?) = x is JsonPrimitive && !x.isString && x.booleanOrNull == null && x.doubleOrNull != null

    /** The reference's same(): numbers by value, other primitives by kind and text, lists and objects by their JSON. */
    fun same(a: JsonElement?, b: JsonElement?): Boolean {
        if (a == null || b == null) return a == null && b == null
        if (isNum(a) && isNum(b)) return (a as JsonPrimitive).doubleOrNull == (b as JsonPrimitive).doubleOrNull
        if (a is JsonPrimitive && b is JsonPrimitive) return a.isString == b.isString && a.content == b.content && (a.isString || isNum(a) == isNum(b))
        if (a == JsonNull || b == JsonNull) return a == b
        return a.toString() == b.toString()
    }

    fun toNumber(v: JsonElement?): Double? {
        val p = v as? JsonPrimitive ?: return null
        if (p == JsonNull) return null
        if (p.isString) return p.content.trim().takeIf { it.isNotEmpty() && NUMBER.matches(it) }?.toDouble()?.takeIf { it.isFinite() }
        if (p.booleanOrNull != null) return null
        return p.doubleOrNull?.takeIf { it.isFinite() }
    }

    /** A condition (4.3): a path (truthy), { path, eq | ne | gt | gte | lt | lte | in | empty }, { not }, { all }, { any }. */
    fun evalCond(c: JsonElement?, ctx: BindCtx): Boolean {
        when (c) {
            null, JsonNull -> return false
            is JsonPrimitive -> {
                if (!c.isString) return c.booleanOrNull ?: false
                return truthy(readPath(c.content, ctx))
            }
            is JsonArray -> return false
            is JsonObject -> {
                if (c.containsKey("not")) return !evalCond(c["not"], ctx)
                if (c.containsKey("all")) return (c["all"] as? JsonArray)?.all { evalCond(it, ctx) } ?: false
                if (c.containsKey("any")) return (c["any"] as? JsonArray)?.any { evalCond(it, ctx) } ?: false
                val x = readPath((c["path"] as? JsonPrimitive)?.contentOrNull, ctx)
                val op = COND_OPS.firstOrNull { c.containsKey(it) } ?: return truthy(x)
                val raw = c[op]
                val v = if (raw is JsonPrimitive && raw.isString && raw.content.contains("{{")) JsonPrimitive(renderTemplate(raw.content, ctx)) else raw
                val nx = toNumber(x)
                val nv = toNumber(v)
                return when (op) {
                    "eq" -> same(x, v)
                    "ne" -> !same(x, v)
                    "gt" -> nx != null && nv != null && nx > nv
                    "gte" -> nx != null && nv != null && nx >= nv
                    "lt" -> nx != null && nv != null && nx < nv
                    "lte" -> nx != null && nv != null && nx <= nv
                    "in" -> (v as? JsonArray)?.any { same(x, it) } ?: false
                    "empty" -> isEmptyValue(x) == jsTruthy(v)
                    else -> false
                }
            }
        }
    }

    /** A tone field: a tone, or { path, map, else } (map keys compared with the value as text). */
    fun resolveTone(t: JsonElement?, ctx: BindCtx, fallback: String = "default"): String {
        if (t is JsonPrimitive && t.isString) return t.content
        val o = t as? JsonObject ?: return fallback
        val path = (o["path"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return fallback
        val x = readPath(path, ctx)
        val key = when (x) {
            null, JsonNull -> ""
            is JsonPrimitive -> WidgetFormat.toText(x)
            else -> x.toString()
        }
        val map = o["map"] as? JsonObject
        val hit = map?.get(key) as? JsonPrimitive
        if (map != null && map.containsKey(key) && hit != null) return hit.content
        return (o["else"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: fallback
    }

    /** A path field's list (items: "<path>" or a list written in place), at most [cap] drawn. */
    fun items(v: JsonElement?, ctx: BindCtx): List<JsonElement> = when (v) {
        is JsonArray -> v
        is JsonPrimitive -> (if (v.isString) readPath(v.content, ctx) else null) as? JsonArray ?: emptyList()
        is JsonObject -> if ((v["bind"] as? JsonPrimitive)?.isString == true) items(v["bind"], ctx) else emptyList()
        else -> emptyList()
    }

    private fun JsonElement.jsonContent(): String = (this as JsonPrimitive).content
}

/** A JSON field's text, when it is a string. */
internal fun JsonElement?.str(): String? = (this as? JsonPrimitive)?.takeIf { it.isString }?.content
internal fun JsonObject.s(k: String): String? = this[k].str()
internal fun JsonObject.b(k: String): Boolean? = (this[k] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull
internal fun JsonObject.n(k: String): Double? = (this[k] as? JsonPrimitive)?.let { if (it.isString) null else it.doubleOrNull }
internal fun JsonObject.o(k: String): JsonObject? = this[k] as? JsonObject
internal fun JsonObject.a(k: String): JsonArray? = this[k] as? JsonArray
