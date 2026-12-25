package mv.obitech.crundi.api.model

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/*
 * A native widget (build spec 6, 4.1 and 4.10): a JSON description built from Crundi's own components, drawn in
 * Compose by ui/widgets/native. GET /api/widgets/doc gives it as { kind: "native", view, chipView, when, state,
 * storeDefaults, html (the fallback an older client shows), problems, … }; every field is optional, so a server
 * without "widgets-native" (no kind) gives a complex widget, as before.
 */

/** The native parts of a widget's doc. [view] null with [problems] is a widget the server could not lint. */
data class NativeDoc(
    val kind: String = "complex",
    val view: JsonObject? = null,
    val chipView: JsonArray? = null,
    val whenRules: JsonArray? = null,
    val state: JsonObject = JsonObject(emptyMap()),
    val storeDefaults: JsonObject = JsonObject(emptyMap()),
    val density: String = "regular",
    val problems: List<String> = emptyList(),
) {
    val isNative: Boolean get() = kind == "native"

    /** The words a failed native widget shows: "This widget could not be drawn: <the first error>". */
    val failure: String? get() = if (isNative && view == null) "This widget could not be drawn: " + (problems.firstOrNull() ?: "its view is missing") else null

    companion object {
        /** From GET /api/widgets/doc's object. Anything missing or of the wrong shape is left at its default. */
        fun fromDoc(o: JsonObject): NativeDoc = NativeDoc(
            kind = o.str("kind") ?: "complex",
            view = o["view"] as? JsonObject,
            chipView = o["chipView"] as? JsonArray,
            whenRules = o["when"] as? JsonArray,
            state = o["state"] as? JsonObject ?: JsonObject(emptyMap()),
            storeDefaults = o["storeDefaults"] as? JsonObject ?: JsonObject(emptyMap()),
            density = (o["widget"] as? JsonObject)?.str("density") ?: o.str("density") ?: "regular",
            problems = (o["problems"] as? JsonArray).orEmpty().mapNotNull(::problemText),
        )

        /** From a widget.json itself (the fixtures, and widget_render's harness): native unless it says "complex": true. */
        fun fromManifest(m: JsonObject): NativeDoc {
            val complex = (m["complex"] as? JsonPrimitive)?.contentOrNull == "true"
            val view = m["view"] as? JsonObject
            return NativeDoc(
                kind = if (!complex && view != null) "native" else "complex",
                view = view,
                chipView = (m["chip"] as? JsonObject)?.get("view") as? JsonArray,
                whenRules = m["when"] as? JsonArray,
                state = m["state"] as? JsonObject ?: JsonObject(emptyMap()),
                storeDefaults = m["store"] as? JsonObject ?: JsonObject(emptyMap()),
                density = m.str("density") ?: "regular",
            )
        }

        /** A problem as words: a string, or { at, message } as "at: message" (the server's problemText). */
        fun problemText(p: JsonElement): String? = when (p) {
            is JsonPrimitive -> p.contentOrNull
            is JsonObject -> {
                val msg = p.str("message") ?: p.str("error") ?: return p.toString()
                val at = p.str("at")
                if (at.isNullOrEmpty()) msg else "$at: $msg"
            }
            JsonNull -> null
            else -> p.toString()
        }

        private fun JsonObject.str(k: String): String? = (this[k] as? JsonPrimitive)?.takeIf { it.isString }?.content
    }
}

/** A file a capture or an upload keeps in the widget's store: { ref, name, size, mime, at } (4.7). */
data class NativeFile(val ref: String, val name: String, val size: Long = 0, val mime: String = "", val at: Long = 0, val path: String = "") {
    fun toJson(): JsonObject = JsonObject(mapOf("ref" to JsonPrimitive(ref), "name" to JsonPrimitive(name), "size" to JsonPrimitive(size), "mime" to JsonPrimitive(mime), "at" to JsonPrimitive(at)))

    companion object {
        fun from(e: JsonElement?): NativeFile? {
            val o = e as? JsonObject ?: return null
            val ref = (o["ref"] as? JsonPrimitive)?.contentOrNull ?: return null
            fun n(k: String) = (o[k] as? JsonPrimitive)?.contentOrNull?.toDoubleOrNull()?.toLong() ?: 0L
            return NativeFile(ref, (o["name"] as? JsonPrimitive)?.contentOrNull ?: ref.substringAfterLast('/'), n("size"), (o["mime"] as? JsonPrimitive)?.contentOrNull.orEmpty(), n("at"), (o["path"] as? JsonPrimitive)?.contentOrNull.orEmpty())
        }

        /** One file or a list of them (a `multiple` field). */
        fun list(e: JsonElement?): List<NativeFile> = when (e) {
            is JsonArray -> e.mapNotNull(::from)
            null, JsonNull -> emptyList()
            else -> listOfNotNull(from(e))
        }
    }
}
