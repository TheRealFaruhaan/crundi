package mv.obitech.crundi.voice

import android.content.Context
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import mv.obitech.crundi.api.CrundiClient
import mv.obitech.crundi.ui.chats.ChatDrafts
import java.net.URI

/**
 * What is typed to Cru and not sent yet (C1, D4): per device and per server, in the chats' drafts file
 * (`crundi_chat_drafts_<host>`) under `crundi_cru_draft`, as the web keeps it in localStorage: a `{v, t}`
 * record, dropped after 30 days with the chats' drafts (ChatDrafts.prune). No server.
 *
 * Written on every change ([save]; empty text removes it), [clear]ed when the text is sent, [load]ed when Cru
 * opens (the keyboard mode reopened when there is one). It is kept across close and reopen, a form switch (the
 * host moves the same screen, CruHost), the chat and voice views, and a restart. Text dropped or shared into
 * the field is part of it; attachments are not kept. Kid mode never shows or saves it (the screen's rule).
 */
class CruDraft(private val kv: ChatDrafts.Store, private val now: () -> Long = System::currentTimeMillis) {

    /** The text to put back in the field; "" when there is none. A bare string (no record) is read as the text. */
    fun load(): String {
        val raw = kv.get(KEY) ?: return ""
        if (!raw.startsWith("{")) return raw
        return try { (Json.parseToJsonElement(raw).jsonObject["v"] as? JsonPrimitive)?.contentOrNull.orEmpty() } catch (e: Exception) { raw }
    }

    /** On every change of the field. Empty text removes the record. */
    fun save(text: String) {
        if (text.isEmpty()) { kv.remove(KEY); return }
        kv.put(KEY, buildJsonObject { put("v", text); put("t", now()) }.toString())
    }

    /** The text was sent. */
    fun clear() = kv.remove(KEY)

    companion object {
        const val KEY = ChatDrafts.CRU_DRAFT

        /** The draft of one server (by its host, as the chats' drafts are kept). */
        fun of(ctx: Context, server: String): CruDraft = CruDraft(ChatDrafts.store(ctx, server))

        /** The draft of the server [api] talks to. */
        fun of(ctx: Context, api: CrundiClient): CruDraft =
            of(ctx, runCatching { URI(api.transport.baseUrl).host }.getOrNull().orEmpty())
    }
}
