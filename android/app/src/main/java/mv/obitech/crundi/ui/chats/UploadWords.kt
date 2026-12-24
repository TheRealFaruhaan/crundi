package mv.obitech.crundi.ui.chats

import java.io.IOException
import mv.obitech.crundi.api.ApiException

/**
 * The upload error's one line (build spec 3, 3.3.6, D19; U3), as the web's
 * CrundiDS.uploadError, rule for rule. Held to the fixture both clients share
 * (scripts/fixtures/upload-error.json, copied byte for byte to test
 * resources upload-error.json), whose note has the rules in order.
 */
object UploadWords {
    /** Words of a connection that never got there or was lost (the web's NO_CONNECTION). */
    private val NO_CONNECTION = Regex(
        "server cannot be reached|failed to fetch|networkerror|network error|network request failed|load failed|err_internet_disconnected|err_network|offline|timed out|timeout",
        RegexOption.IGNORE_CASE,
    )
    private val HEAD = Regex("^\\s*(?:could not upload[^:]*:|upload failed:?|error:)\\s*", RegexOption.IGNORE_CASE)

    /**
     * [status] the HTTP status (0: no answer, the connection's trouble; below
     * 0: not the server's at all, a file that could not be read); [message] the words;
     * [noProject] when the chat has none; [offline] when the call never
     * reached the server (the web's offline or TypeError).
     */
    fun line(name: String, status: Int, message: String, noProject: Boolean = false, offline: Boolean = false): String {
        val head = "Could not upload ${name.ifEmpty { "the file" }}: "
        val st = status.coerceAtLeast(0)
        return head + when {
            noProject -> "this chat has no project"
            // No answer at all (status 0): on Android that is always the connection (a socket's "reset" is no words of the
            // server's); the web's status-0 rule (empty or NO_CONNECTION) says the same of every case the fixture has.
            offline || status == 0 || (status < 0 && NO_CONNECTION.containsMatchIn(message)) -> "the server cannot be reached. Check the connection and try again"
            st >= 500 -> "the server had a problem ($st). Try again"
            st == 413 -> "the file is too large for the server"
            st == 401 || st == 403 -> "you are signed out. Sign in again"
            else -> {
                var said = message
                repeat(3) { said = said.replaceFirst(HEAD, "") }
                said = firstSentence(said)
                when {
                    said.isEmpty() -> if (status < 0) "the file could not be read" else "the server refused it ($st)"
                    said.length > 1 && said[0].isUpperCase() && said[1].isLowerCase() -> said[0].lowercaseChar() + said.substring(1)
                    else -> said
                }
            }
        }
    }

    /**
     * What went wrong as a line: an [ApiException] by its status (0 is a
     * server that could not be reached), an [IOException] as no connection
     * (a FileNotFoundException is the file's), anything else by its own words.
     */
    fun line(name: String, error: Throwable, noProject: Boolean = false): String = when (error) {
        is ApiException -> line(name, error.status, error.message, noProject)
        // A file that cannot be read is the file's own trouble, in its own words.
        is java.io.FileNotFoundException -> line(name, -1, error.message.orEmpty(), noProject)
        is IOException -> line(name, 0, error.message.orEmpty(), noProject, offline = true)
        else -> line(name, -1, error.message.orEmpty(), noProject)
    }

    /** Spaces made one, cut after its first ".", "!" or "?" that ends a word, and full stops at its end taken off. */
    internal fun firstSentence(message: String): String {
        val s = message.replace(Regex("\\s+"), " ").trim()
        val m = Regex("^(.*?[.!?])(?:\\s|$)").find(s)
        return (m?.groupValues?.get(1) ?: s).trimEnd('.').trim()
    }
}
