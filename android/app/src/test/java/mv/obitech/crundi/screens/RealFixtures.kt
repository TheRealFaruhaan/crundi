package mv.obitech.crundi.screens

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.coroutines.runBlocking
import mv.obitech.crundi.api.ApiResponse
import mv.obitech.crundi.api.model.ChatModel
import mv.obitech.crundi.ui.shell.AppServices
import java.io.File

/**
 * Real data for the pictures (F25), so they can be laid beside the web's: Claude Code 2.1.347's own model list
 * (a copy of scripts/fixtures/claude-init-models-2.1.347.json), made into the menu's list as the server does
 * (src/chat-models.js modelsFromInit and windowOf: no "default", no overflow models, Claude Code's order).
 */
object RealFixtures {
    private const val EFFORTS = "low medium high xhigh max"

    val models: List<ChatModel> by lazy {
        val text = RealFixtures::class.java.classLoader!!.getResource("claude-init-models-2.1.347.json")!!.readText()
        val all = Json.parseToJsonElement(text).jsonObject["models"]!!.jsonArray
        all.mapNotNull { el ->
            val m = el as? JsonObject ?: return@mapNotNull null
            fun s(k: String) = (m[k] as? JsonPrimitive)?.contentOrNull.orEmpty()
            val id = s("value").trim()
            if (id.isEmpty() || id == "default" || (m["overflow"] as? JsonPrimitive)?.booleanOrNull == true) return@mapNotNull null
            val efforts = (m["supportedEffortLevels"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }?.filter { it in EFFORTS.split(" ") }.orEmpty()
            val full = s("resolvedModel").ifEmpty { id }
            ChatModel(id, full, s("displayName").ifEmpty { id }, s("description"), efforts, windowOf(full))
        }.distinctBy { it.id }
    }

    /** The context window by the server's MODEL_WINDOWS rules. */
    private fun windowOf(full: String): Long = when {
        Regex("haiku[-_ .]?4", RegexOption.IGNORE_CASE).containsMatchIn(full) -> 200_000
        Regex("fable", RegexOption.IGNORE_CASE).containsMatchIn(full) -> 1_000_000
        Regex("(opus|sonnet|haiku)[-_ .]?5", RegexOption.IGNORE_CASE).containsMatchIn(full) -> 1_000_000
        else -> 0
    }

    /**
     * A real picture for the chat fixture's show_image row (its 3fa9c0d1e2b4a5f6.png, a phone screenshot): one of
     * the site's own phone screenshots (docs/assets), read where it stands, never copied into the tests.
     */
    private val phoneShot: ByteArray? by lazy {
        listOf("../../docs/assets/shot-mobile-terminal.jpg", "../docs/assets/shot-mobile-terminal.jpg", "docs/assets/shot-mobile-terminal.jpg")
            .map(::File).firstOrNull { it.isFile }?.readBytes()
    }

    /**
     * Test services whose server answers the chat's media with that picture, already in the image cache, so a
     * picture of the chat draws it (a picture does not wait for a load on another thread).
     */
    fun chatServices(): AppServices {
        val bytes = phoneShot ?: return FakeServices.default()
        val t = FakeApi.transport()
        t.on("GET /api/chat-media") { ApiResponse(200, headers = mapOf("Content-Type" to "image/jpeg"), bytes = bytes) }
        val s = FakeServices.default(transport = t)
        runBlocking { s.api.images.load("/api/chat-media?session=a1b2c3d4e5f60718&name=3fa9c0d1e2b4a5f6.png", 1280) }
        return s
    }
}
