package mv.obitech.crundi.ui.widgets.native

import java.time.Instant
import java.time.ZoneId
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.model.NativeDoc

/**
 * The shared native widget fixtures (scripts/fixtures/native-widgets/, copied under test/resources/native-widgets/
 * and held equal to the originals by NativeLogicTest): every component sample and the four worked examples.
 */
object NativeFixtures {
    private val json = Json { ignoreUnknownKeys = true }

    fun text(path: String): String =
        (NativeFixtures::class.java.getResource("/native-widgets/$path") ?: error("no fixture $path")).readText().replace("\r\n", "\n")

    fun obj(path: String): JsonObject = json.parseToJsonElement(text(path)).jsonObject

    val components: List<String> by lazy { listFolder("components") }
    val examples: List<String> by lazy { listFolder("examples") }

    private fun listFolder(dir: String): List<String> {
        val url = NativeFixtures::class.java.getResource("/native-widgets/$dir") ?: error("no fixture folder $dir")
        return java.io.File(url.toURI()).listFiles().orEmpty().map { it.name }.filter { it.endsWith(".json") }.map { it.removeSuffix(".json") }.sorted()
    }

    fun epoch(iso: String?): Long = iso?.let { Instant.parse(it).toEpochMilli() } ?: 0L

    /** A runtime for a fixture as every client mounts it: manifest.view with its data, store and errors, at its now, in UTC. */
    fun runtime(fx: JsonObject, phone: Boolean): NativeRuntime {
        val m = fx["manifest"] as JsonObject
        val doc = NativeDoc.fromManifest(m)
        val now = epoch((fx["now"] as? JsonPrimitive)?.content)
        val rt = NativeRuntime(doc, NativeContext((m["slot"] as? JsonPrimitive)?.content ?: "cell", phone), now, ZoneId.of("UTC")) { now }
        val errors = (fx["errors"] as? JsonObject).orEmpty().mapValues { (_, v) -> (v as? JsonPrimitive)?.content }
        for ((k, v) in (fx["data"] as? JsonObject).orEmpty()) rt.data(k, v, errors[k])
        for ((k, e) in errors) if ((fx["data"] as? JsonObject)?.containsKey(k) != true) rt.data(k, null, e)
        rt.storeAll(fx["store"] as? JsonObject)
        rt.primed()
        return rt
    }

    /** Every component type a view uses, at any depth (templates, cells, slots and all). */
    fun typesIn(e: JsonElement?, out: MutableSet<String> = sortedSetOf()): Set<String> {
        when (e) {
            is JsonObject -> {
                (e["type"] as? JsonPrimitive)?.takeIf { it.isString }?.let { t -> out += t.content }
                for ((k, v) in e) if (k != "options" && k != "manifest") typesIn(v, out)
            }
            is kotlinx.serialization.json.JsonArray -> for (x in e) typesIn(x, out)
            else -> Unit
        }
        return out
    }
}
