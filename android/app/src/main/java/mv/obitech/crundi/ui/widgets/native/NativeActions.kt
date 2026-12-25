package mv.obitech.crundi.ui.widgets.native

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.model.NativeFile

/*
 * The actions with no script (build spec 6, 4.5): prompt, link, set, toggle, save, copy, sort, filter, emit, run,
 * download, sound and speak. Each returns null when it went well, else the words for why not (shown as the alert
 * line under the button or the form). Prompts, commands and tools need the owner's approval on the server, as
 * today; nothing here goes around it.
 */
internal object NativeActions {
    /** The local-state key a table's sort is kept under, and its filter's. */
    fun sortKey(table: String) = "\$sort.$table"
    fun filterKey(table: String) = "\$filter.$table"

    suspend fun run(rt: NativeRuntime, a: JsonObject, ctx: BindCtx, form: String?): String? {
        val host = rt.host
        return when (a.s("kind")) {
            "prompt" -> {
                // Sent words: a missing value is "" ("–" is for display only).
                val text = NativeBind.evalPayloadText(a["text"], ctx)
                val files = a.a("attach").orEmpty().flatMap { p -> NativeFile.list(NativeBind.readPath(p.str(), ctx)) }
                // The server adds the files' absolute paths from their refs (4.7, 4): the same call on every client.
                val args = JsonObject(mapOf("text" to JsonPrimitive(text), "attach" to JsonArray(files.map { JsonPrimitive(it.ref) })))
                host.call("prompt", args).err()
            }
            "link" -> {
                val url = NativeBind.evalText(a["url"], ctx).trim()
                if (!isWebLink(url)) NativeWords.ONLY_WEB_LINKS else { host.openLink(url); null }
            }
            "set" -> {
                val key = a.s("key") ?: return NativeWords.NOT_A_KEY
                rt.setBind(key, NativeBind.evalLiteral(a["value"], ctx) ?: JsonNull)
            }
            "toggle" -> {
                val key = a.s("key") ?: return NativeWords.NOT_A_KEY
                rt.setBind(key, JsonPrimitive(!NativeBind.truthy(NativeBind.readPath(key, rt))))
            }
            "save" -> {
                val keys = a.a("keys")
                if (keys != null && keys.isNotEmpty()) {
                    for (k in keys) { val p = k.str() ?: continue; rt.setBind(p, NativeBind.readPath(p, rt))?.let { return it } }
                    null
                } else if (form != null) saveForm(rt, form) else null
            }
            "copy" -> { rt.copy(NativeBind.evalText(a["text"], ctx)); host.toast(NativeWords.COPIED); null }
            "sort" -> {
                val t = a.s("table") ?: return null
                rt.setState(sortKey(t), JsonObject(mapOf("by" to (a["by"] ?: JsonNull), "order" to (a["order"] ?: JsonPrimitive("asc")))))
                null
            }
            "filter" -> {
                val t = a.s("table") ?: return null
                rt.setState(filterKey(t), JsonPrimitive(NativeBind.evalText(a["value"], ctx)))
                null
            }
            "emit" -> host.call("emit", JsonObject(mapOf("name" to (a["name"] ?: JsonPrimitive("")), "payload" to (NativeBind.evalLiteral(a["payload"], ctx) ?: JsonObject(emptyMap()))))).err()
            "run" -> host.call("action", JsonObject(mapOf("name" to (a["name"] ?: JsonPrimitive("")), "params" to (NativeBind.evalLiteral(a["params"], ctx) ?: JsonObject(emptyMap()))))).err()
            "download" -> rt.download(a, ctx, false)
            "sound" -> { if (!host.muted) rt.sound.play(rt, a, ctx); null }
            "speak" -> {
                if (!host.muted) {
                    val text = NativeBind.evalText(a["text"], ctx).take(300)
                    if (text.isNotBlank()) rt.sound.speak(rt, text)
                }
                null
            }
            else -> NativeWords.unknownAction(a.s("kind"))
        }
    }

    /** The store keys whose files the prompts of [action] take along. */
    fun attached(action: JsonElement?): Set<String> =
        (when (action) { is JsonArray -> action.toList(); null -> emptyList(); else -> listOf(action) })
            .flatMap { a -> (a as? JsonObject)?.takeIf { it.s("kind") == "prompt" }?.a("attach").orEmpty().mapNotNull { it.str() } }.toSet()

    /** Saves a form's fields as one write: store.set with the form's object. */
    suspend fun saveForm(rt: NativeRuntime, id: String): String? {
        val f = rt.forms[id] ?: return null
        if (f.drafts.isEmpty()) return null
        var obj = (rt.store(id) as? JsonObject) ?: JsonObject(emptyMap())
        for ((k, v) in f.drafts) obj = setIn(obj, k.split('.'), v ?: JsonNull) as JsonObject
        return rt.setBind("store.$id", obj)
    }

    fun isWebLink(url: String): Boolean = Regex("^https?://[^\\s]+$", RegexOption.IGNORE_CASE).matches(url)

    private fun NativeResult.err(): String? = if (ok) null else error ?: NativeWords.DID_NOT_WORK
}

/** The field's value as the form's drafts key it (the path under the form's store key). */
internal fun formFieldKey(path: String, form: String): String? {
    val (root, top, rest) = splitBind(path) ?: return null
    return if (root == "store" && top == form && rest.isNotEmpty()) rest.joinToString(".") else null
}
