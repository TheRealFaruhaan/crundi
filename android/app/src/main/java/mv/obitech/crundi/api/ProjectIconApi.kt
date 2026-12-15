package mv.obitech.crundi.api

import kotlinx.serialization.json.JsonObject

/**
 * What the server says a project's picture is now: its address (which changes
 * with the picture) and where it comes from, "own", "found" or null (the
 * letters). The state broadcast brings the same to every client.
 */
data class IconResult(val icon: String?, val iconSource: String?)

/**
 * The server has no own-icon routes (an older server: a 405, or a 404 that is
 * the router's own "Not found"). Not an [ApiException]: a screen shows its
 * own words for it, never the router's.
 */
class ProjectIconsUnsupported : Exception(WORDS) {
    companion object {
        const val WORDS = "This server does not support your own icons"
    }
}

/**
 * A project's own icon (capability "project-icon-own", build spec 2.6). Owner
 * only. The picture goes as its raw bytes with its type; the server takes the
 * type from the bytes and says what is wrong in words fit to show ("The
 * picture is over 2 MB", "Not a square picture (300 × 200)"), which come back
 * as the [ApiException]'s message.
 */
class ProjectIconApi internal constructor(private val rpc: Rpc) {

    /**
     * Set or replace [project]'s own icon: PUT /api/project-icon/own with
     * [bytes] as the body and [contentType] (image/png, image/jpeg,
     * image/webp, image/svg+xml or image/x-icon).
     * Throws [ApiException] with the server's words, or [ProjectIconsUnsupported].
     */
    suspend fun upload(project: String, bytes: ByteArray, contentType: String): IconResult = call {
        val body = Upload(contentType, bytes.size.toLong(), { out, count -> out.write(bytes); count(bytes.size.toLong()) }, sourceSize = bytes.size.toLong())
        rpc.call("PUT", PATH, mapOf("project" to project), upload = body)
    }

    /**
     * Remove [project]'s own icon: what is found in its folder shows again,
     * or the letters. Nothing set is no error (the same answer).
     */
    suspend fun remove(project: String): IconResult = call { rpc.call("DELETE", PATH, mapOf("project" to project)) }

    private suspend fun call(send: suspend () -> JsonObject): IconResult {
        val r = try { send() } catch (e: ApiException) {
            if (missing(e)) throw ProjectIconsUnsupported()
            throw e
        }
        return IconResult(r.str("icon")?.takeIf { it.isNotEmpty() }, r.str("iconSource")?.takeIf { it.isNotEmpty() })
    }

    companion object {
        const val PATH = "/api/project-icon/own"
        const val CAPABILITY = "project-icon-own"

        /**
         * The route is not there: any 405, or a 404 carrying the router's own
         * "Not found" (an unknown project is a 404 too, "Unknown project",
         * and is said as it is). As ui.components.routeMissing, plus the 405.
         */
        internal fun missing(e: ApiException): Boolean =
            e.status == 405 || (e.status == 404 && e.message.trim().trimEnd('.').equals("Not found", ignoreCase = true))
    }
}
