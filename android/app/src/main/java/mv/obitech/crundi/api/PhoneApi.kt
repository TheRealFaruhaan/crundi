package mv.obitech.crundi.api

import kotlinx.serialization.Serializable

/**
 * The Phone app page of Settings (the web's Access › Phone app): pairing another phone by a picture it scans, and the
 * push key and relay that notifications reach phones through. A server without them answers 404.
 */
class PhoneApi internal constructor(private val rpc: Rpc, private val origin: String) {

    /** A code for one phone, good for a few minutes. */
    suspend fun pairStart(): PairCode = rpc.read(rpc.post("/api/pair/start", mapOf("origin" to origin)), null)

    /** Whether a phone used [code] yet: waiting, paired or expired. */
    suspend fun pairStatus(code: String): PairState = rpc.read(rpc.post("/api/pair/status", mapOf("code" to code)), null)

    /** Takes [code] back: one left behind is a login nobody watches. */
    suspend fun pairCancel(code: String) { rpc.post("/api/pair/cancel", mapOf("code" to code)) }

    suspend fun push(): PushStatus = rpc.read(rpc.get("/api/push/mobile"), null)

    /** Saves the key; the relay is asked whether it takes it. */
    suspend fun setKey(key: String): PushKeySaved = rpc.read(rpc.post("/api/push/mobile/key", mapOf("key" to key), slow = true), null)

    suspend fun removeKey() { rpc.delete("/api/push/mobile/key") }

    /** A test to every phone. [PushTest.sent] false: none went, and [PushTest.note] says why. */
    suspend fun test(): PushTest = rpc.read(rpc.post("/api/push/mobile/test", slow = true), null)

    /** "" is the published relay. A change removes the key. */
    suspend fun setRelay(url: String): PushRelay = rpc.read(rpc.post("/api/push/mobile/relay", mapOf("relayUrl" to url), slow = true), null)
}

@Serializable data class PairCode(val code: String = "", val link: String = "", val expiresIn: Int = 300, val insecure: Boolean = false)
@Serializable data class PairState(val state: String = "", val device: PairedDevice? = null)
@Serializable data class PairedDevice(val name: String = "")

/** Never the key itself, only its end ([keyHint]). [contact]: who gives one out for the relay in use. */
@Serializable
data class PushStatus(
    val hasKey: Boolean = false, val keyHint: String = "", val relayUrl: String = "", val customRelay: Boolean = false,
    val contact: PushContact? = null, val keyHelp: String = "", val devices: List<PushDevice> = emptyList(), val lastError: String = "",
)
@Serializable data class PushContact(val telegram: String = "", val url: String = "", val text: String = "")
@Serializable data class PushDevice(val id: String = "", val name: String = "")
@Serializable data class PushKeySaved(val accepted: Boolean = true, val label: String = "", val error: String = "")
@Serializable data class PushTest(val sent: Boolean = false, val note: String = "")
@Serializable data class PushRelay(val reachable: Boolean = true, val error: String = "")
