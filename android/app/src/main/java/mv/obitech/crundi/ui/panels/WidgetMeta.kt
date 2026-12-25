package mv.obitech.crundi.ui.panels

import java.math.BigDecimal
import java.math.RoundingMode
import java.time.Instant
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import mv.obitech.crundi.api.model.Widget

/*
 * A widget's meta, the short value beside its title (build spec 6, 1.3 and O9): a template
 * ("{{task.progress.done}} of {{task.progress.total}}") or { source, path, format }, worked out from the data the
 * client already has. Paths, templates and formats are the server's reference (src/widget-native.js: readPath,
 * format), held to the same words by scripts/fixtures/native-widgets/formats.json. Pure: no I/O.
 */

/** The longest meta shown (crundi.meta's cap, 1.3). */
const val META_MAX = 80

/** The data sources [meta] reads: a template's first path parts, or the object's source. */
fun metaSources(meta: JsonElement?): Set<String> = when (meta) {
    is JsonPrimitive -> if (!meta.isString) emptySet() else TEMPLATE.findAll(meta.content).mapNotNull { m -> WidgetFormat.parsePath(m.groupValues[1].trim())?.firstOrNull() as? String }
        .filter { it !in setOf("store", "state", "row", "index", "now", "error") }.toSet()
    is JsonObject -> (meta["source"] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotEmpty() }?.let { setOf(it) }.orEmpty()
    else -> emptySet()
}

/**
 * The meta's text from [data] (source name to its value), "" when it names none or reads nothing. A template's
 * missing value is "–", as everywhere a template is filled; { source, path, format } with nothing at its path is "".
 */
fun metaText(meta: JsonElement?, data: Map<String, JsonElement?>, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): String {
    val out = when (meta) {
        null, JsonNull -> ""
        is JsonPrimitive -> if (meta.isString) metaTemplate(meta.content, data, now, zone) else ""
        is JsonObject -> {
            val source = (meta["source"] as? JsonPrimitive)?.contentOrNull.orEmpty()
            val path = (meta["path"] as? JsonPrimitive)?.contentOrNull.orEmpty()
            val fmt = (meta["format"] as? JsonPrimitive)?.contentOrNull.orEmpty()
            if (source.isEmpty()) "" else {
                val v = WidgetFormat.readPath(if (path.isEmpty()) source else "$source.$path", data)
                if (v == null || v == JsonNull) "" else WidgetFormat.format(v, fmt, now, zone)
            }
        }
        else -> ""
    }
    return out.replace(WHITE, " ").trim().take(META_MAX)
}

private val WHITE = Regex("""\s+""")

/**
 * A meta template's words, as the web's metaFrom: a value the data lacks says nothing (no dash), and a template
 * none of whose values is there yet says nothing at all.
 */
private fun metaTemplate(str: String, data: Map<String, JsonElement?>, now: Long, zone: ZoneId): String {
    var any = false
    val out = TEMPLATE.replace(str) { m ->
        val v = WidgetFormat.readPath(m.groupValues[1].trim(), data)
        if (v == null || v == JsonNull) "" else { any = true; WidgetFormat.format(v, m.groupValues[2], now, zone) }
    }
    return if (!any && str.contains("{{")) "" else out
}

/** The meta a header shows: a complex widget's own crundi.meta text when it has said one, else the manifest's. */
fun shownMeta(w: Widget?, data: Map<String, JsonElement?>, said: String?): String =
    said?.trim()?.take(META_MAX)?.takeIf { it.isNotEmpty() } ?: metaText(w?.meta, data)

private val TEMPLATE = Regex("""\{\{\s*([^{}|]*?)\s*(?:\|\s*([A-Za-z0-9]*)\s*)?\}\}""")

/** The server's format and path reader (src/widget-native.js), ported. */
object WidgetFormat {
    private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    private val PATH = Regex("""^[A-Za-z_$][\w$-]*(?:\.[\w$-]+|\[-?\d+])*$""")
    private val PART = Regex("""([A-Za-z_$\d][\w$-]*)|\[(-?\d+)]""")
    private val NUMBER = Regex("""^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$""")
    private val ISO = Regex("""^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?(Z|[+-]\d{2}:?\d{2})?$""")

    /** "a.b[0].c" → [a, b, 0, c]; null when it is not a path. */
    fun parsePath(p: String): List<Any>? {
        if (!PATH.matches(p)) return null
        val out = ArrayList<Any>()
        for (m in PART.findAll(p)) {
            val idx = m.groups[2]?.value
            val name = m.groups[1]?.value
            out += when {
                idx != null -> idx.toInt()
                name != null && out.isNotEmpty() && name.all { it.isDigit() } -> name.toInt()
                else -> name!!
            }
        }
        return out
    }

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

    /** A path against the sources' values: "<source>.<a>.<b>[0]". Only data paths: a header has no store, state or row. */
    fun readPath(p: String, data: Map<String, JsonElement?>): JsonElement? {
        val parts = parsePath(p) ?: return null
        val root = parts.first() as? String ?: return null
        if (root in setOf("now", "index", "row", "state", "store", "error")) return null
        var base: JsonElement? = data[root]
        for (k in parts.drop(1)) base = step(base, k)
        return base
    }

    private fun roundAway(x: Double, d: Int): Double {
        // Math.round of the absolute double, as the reference: 1.005 to 2 decimals is 1 (the double is 1.00499…).
        val p = Math.pow(10.0, d.toDouble())
        val r = Math.signum(x) * Math.floor(Math.abs(x) * p + 0.5) / p
        return if (r == 0.0) 0.0 else r
    }

    private fun group(digits: String) = digits.reversed().chunked(3).joinToString(",").reversed()

    private fun decimal(x: Double, d: Int, fixed: Boolean = false, grouped: Boolean = true): String {
        val r = roundAway(x, d)
        var s = BigDecimal(Math.abs(r)).setScale(d, RoundingMode.HALF_UP).toPlainString()
        var i = s.substringBefore('.')
        var f = if (s.contains('.')) s.substringAfter('.') else ""
        if (!fixed) f = f.trimEnd('0')
        if (grouped) i = group(i)
        return (if (r < 0) "-" else "") + i + (if (f.isNotEmpty()) ".$f" else "")
    }

    private fun rawNumber(v: Double): String =
        if (v == Math.floor(v) && Math.abs(v) < 1e15) (if (v == 0.0) "0" else v.toLong().toString()) else decimal(v, 4, grouped = false)

    /** A value as text with no format. */
    fun toText(v: JsonElement?, empty: String = "–"): String = when (v) {
        null, JsonNull -> empty
        is JsonPrimitive -> when {
            v.isString -> v.content
            v.booleanOrNull != null -> v.content
            else -> v.doubleOrNull?.let { if (it.isFinite()) rawNumber(it) else empty } ?: v.content
        }
        else -> v.toString()
    }

    private fun toNumber(v: JsonElement): Double? {
        val p = v as? JsonPrimitive ?: return null
        // A number string too large for a double ("1e400") is text, as on the web.
        if (p.isString) return p.content.trim().takeIf { it.isNotEmpty() && NUMBER.matches(it) }?.toDouble()?.takeIf { it.isFinite() }
        if (p.booleanOrNull != null) return null
        return p.doubleOrNull?.takeIf { it.isFinite() }
    }

    private fun toTime(v: JsonElement, zone: ZoneId): Long? {
        val p = v as? JsonPrimitive ?: return null
        if (!p.isString) return if (p.booleanOrNull != null) null else p.doubleOrNull?.takeIf { it.isFinite() }?.toLong()
        val m = ISO.matchEntire(p.content.trim()) ?: return null
        val g = m.groupValues
        val y = g[1].toInt(); val mo = g[2].toInt(); val d = g[3].toInt()
        val h = g[4].ifEmpty { "0" }.toInt(); val mi = g[5].ifEmpty { "0" }.toInt(); val s = g[6].ifEmpty { "0" }.toInt()
        val ms = if (g[7].isEmpty()) 0 else (g[7] + "00").take(3).toInt()
        if (mo !in 1..12 || d !in 1..31 || h > 23 || mi > 59 || s > 60) return null
        val local = runCatching { LocalDateTime.of(y, mo, d, h, mi, minOf(s, 59), ms * 1_000_000) }.getOrNull() ?: return null
        val off = g[8]
        if (off.isEmpty()) return local.atZone(zone).toInstant().toEpochMilli()
        var t = local.atZone(ZoneId.of("UTC")).toInstant().toEpochMilli()
        if (off != "Z") {
            val sign = if (off[0] == '-') -1 else 1
            val o = off.drop(1).replace(":", "")
            t -= sign * (o.take(2).toLong() * 60 + o.drop(2).take(2).toLong()) * 60_000
        }
        return t
    }

    private fun pad2(n: Int) = n.toString().padStart(2, '0')
    private fun plural(n: Long, word: String) = "$n $word" + if (n == 1L) "" else "s"

    /** Formats a value (build spec 6, 4.3). A value a number format cannot read is shown as text; a missing one is [empty]. */
    fun format(value: JsonElement?, fmt: String, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault(), empty: String = "–"): String {
        if (value == null || value == JsonNull) return empty
        if (value is JsonPrimitive && value.isString && value.content.isEmpty()) return ""
        if (fmt.isEmpty()) return toText(value, empty)
        if (fmt in setOf("ago", "time", "date", "datetime")) {
            val t = toTime(value, zone) ?: return toText(value, empty)
            val f = ZonedDateTime.ofInstant(Instant.ofEpochMilli(t), zone)
            val n = ZonedDateTime.ofInstant(Instant.ofEpochMilli(now), zone)
            val date = "${f.dayOfMonth} ${MONTHS[f.monthValue - 1]}" + if (f.year != n.year) " ${f.year}" else ""
            val time = pad2(f.hour) + ":" + pad2(f.minute)
            when (fmt) {
                "time" -> return time
                "date" -> return date
                "datetime" -> return "$date $time"
            }
            val diff = now - t
            val ad = Math.abs(diff)
            if (ad < 60_000) return "just now"
            if (ad < 3_600_000) { val k = ad / 60_000; return if (diff > 0) plural(k, "minute") + " ago" else "in " + plural(k, "minute") }
            val days = n.toLocalDate().toEpochDay() - f.toLocalDate().toEpochDay()
            if (days == 0L) { val k = ad / 3_600_000; return if (diff > 0) plural(k, "hour") + " ago" else "in " + plural(k, "hour") }
            if (days == 1L) return "yesterday"
            if (days == -1L) return "tomorrow"
            return date
        }
        val v = toNumber(value) ?: return toText(value, empty)
        // A minus only when what is shown is not zero: -0.001 as money is $0.00, -0.4 bytes 0 B, -500 ms 0:00.
        fun signAt(shown: Double) = if (v < 0 && shown > 0) "-" else ""
        return when (fmt) {
            "num" -> decimal(v, 2)
            "int" -> decimal(v, 0)
            "compact" -> {
                if (Math.abs(roundAway(v, 1)) < 1000) decimal(v, 1) else {
                    val units = listOf("", "k", "M", "B", "T")
                    var u = minOf(4, Math.floor(Math.log10(Math.abs(v)) / 3).toInt())
                    var r = roundAway(v / Math.pow(1000.0, u.toDouble()), 1)
                    if (Math.abs(r) >= 1000 && u < 4) { u++; r = roundAway(v / Math.pow(1000.0, u.toDouble()), 1) }
                    decimal(r, 1) + units[u]
                }
            }
            "pct" -> decimal(v, 0) + "%"
            "pct1" -> decimal(v, 1, fixed = true) + "%"
            "money" -> signAt(roundAway(Math.abs(v), 2)) + "$" + decimal(Math.abs(v), 2, fixed = true)
            "bytes" -> {
                val units = listOf("B", "KB", "MB", "GB", "TB", "PB")
                val a = Math.abs(v)
                if (roundAway(a, 0) < 1024) signAt(roundAway(a, 0)) + decimal(a, 0) + " B" else {
                    var u = maxOf(1, minOf(5, Math.floor(Math.log(a) / Math.log(1024.0)).toInt()))
                    var r = roundAway(a / Math.pow(1024.0, u.toDouble()), 1)
                    if (r >= 1024 && u < 5) { u++; r = roundAway(a / Math.pow(1024.0, u.toDouble()), 1) }
                    signAt(r) + decimal(r, 1) + " " + units[u]
                }
            }
            "duration" -> {
                val s = roundAway(Math.abs(v) / 1000, 0).toLong()
                if (s == 0L) { if (v == 0.0) "0s" else "<1s" } else signAt(s.toDouble()) + when {
                    s < 60 -> "${s}s"
                    s < 3600 -> "${s / 60}m ${pad2((s % 60).toInt())}s"
                    s < 86400 -> "${s / 3600}h ${pad2(((s / 60) % 60).toInt())}m"
                    else -> "${s / 86400}d ${pad2(((s / 3600) % 24).toInt())}h"
                }
            }
            "clock" -> {
                val s = Math.floor(Math.abs(v) / 1000).toLong()
                val h = s / 3600; val m = (s / 60) % 60; val ss = s % 60
                signAt(s.toDouble()) + (if (h > 0) "$h:${pad2(m.toInt())}" else m.toString()) + ":" + pad2(ss.toInt())
            }
            else -> toText(value, empty)
        }
    }
}
