package mv.obitech.crundi.screens

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.ChatSuggestion
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The chat's transcript (build spec 3, 3.1; 6.2's chat3-log, chat3-tools,
 * chat3-diff), each on a phone and, as "-tablet", 820 wide: day markers,
 * your bubble, Claude's text, thinking, the run of tools and their words,
 * groups, the to-do list, diffs, the result line, notices and errors, the
 * activity row and the suggested reply.
 */
class Chat3LogScreens : ScreenshotTest() {
    private val none = object : ChatActions {}
    private fun obj(s: String): JsonObject = CrundiJson.parseToJsonElement(s).jsonObject
    private val now = FixedClock.NOW
    private val day = 86_400_000L
    private fun tool(id: String, name: String, input: String, result: String? = "", isError: Boolean = false, status: String = "done", at: Long = now - 600_000, group: String = "", summary: String = "") =
        ChatEntry(id, "tool", toolUseId = "tu_$id", name = name, input = obj(input), result = result, isError = isError, status = status, at = at, group = group, groupSummary = summary)

    private val read = (1..212).joinToString("\n") { "$it→ line" }

    private val log = ChatState(
        "c3log", loaded = true, project = "crundi", title = "Token refresh", status = "running", model = "opus",
        messages = listOf(
            ChatEntry("u0", "user", text = "Why does the API client log people out after an hour?", at = now - day - 3_600_000),
            ChatEntry("a0", "assistant-text", text = "The access token lasts an hour and nothing renews it. I'll look at **AuthInterceptor**.", at = now - day - 3_500_000),
            ChatEntry("u1", "user", text = "Fix it, and keep the retry once on a 401.", at = now - 900_000),
            ChatEntry("th", "thinking", text = "The interceptor reads the token once at start. A 401 should renew it and retry the request once, guarded so two calls do not both renew.", tokens = 12_000, at = now - 890_000),
            tool("r1", "Read", """{"file_path":"/w/android/app/src/main/java/api/AuthInterceptor.kt"}""", read, at = now - 880_000),
            tool("g1", "Grep", """{"pattern":"refreshToken","path":"android/"}""", "Found 4 files\na.kt\nb.kt\nc.kt\nd.kt", at = now - 870_000),
            ChatEntry("a1", "assistant-text", text = "Found it: the token is read once. I've made a 401 renew it and retry once.", at = now - 600_000),
            ChatEntry("res", "result", durationMs = 48_300, costUsd = 0.4127, at = now - 590_000),
            ChatEntry("n1", "notice", text = "Model changed to Opus", at = now - 580_000),
            ChatEntry("u2", "user", text = "/compact keep the auth notes", at = now - 30_000),
        ),
        state = AgentState.Working,
    )

    private val tools = ChatState(
        "c3tools", loaded = true, project = "crundi", title = "Tests", status = "running", model = "opus",
        messages = listOf(
            ChatEntry("u1", "user", text = "Run the tests and fix what fails.", at = now - 900_000),
            tool("b1", "Bash", """{"command":"npm test","description":"Run the tests"}""", "3 failing\nExit code 1", isError = true),
            tool("e1", "Edit", """{"file_path":"src/auth.ts","old_string":"a\nb\nc\nd","new_string":"${(1..18).joinToString("\\n") { "n$it" }}"}"""),
            tool("w1", "Write", """{"file_path":"src/retry.ts","content":"${(1..40).joinToString("\\n") { "l$it" }}"}"""),
            tool("x1", "Glob", """{"pattern":"**/*.snap"}""", "boom", isError = true),
            tool("k1", "Read", """{"file_path":"src/a.ts"}""", "1\n2\n3", group = "grp1", summary = "Read 3 files"),
            tool("k2", "Read", """{"file_path":"src/b.ts"}""", "1\n2", group = "grp1", summary = "Read 3 files"),
            tool("k3", "Read", """{"file_path":"src/c.ts"}""", "1", group = "grp1", summary = "Read 3 files"),
            tool("t1", "TodoWrite", """{"todos":[{"content":"Renew the token on a 401","status":"completed"},{"content":"Retry the request once","status":"in_progress","activeForm":"Retrying the request once"},{"content":"Test it on Windows","status":"pending"}]}"""),
            ChatEntry("err", "error", text = "API Error: 529 Overloaded. Retrying in 4 s."),
            tool("b2", "Bash", """{"command":"npm test -- auth","description":"Run the auth tests"}""", null, status = "running", at = now - 65_000),
        ),
        state = AgentState.Working,
    )

    private val diff = ChatState(
        "c3diff", loaded = true, project = "crundi", title = "Diff", status = "running", model = "opus",
        messages = listOf(
            ChatEntry("u1", "user", text = "Renew the token on a 401.", at = now - 700_000),
            tool("e1", "Edit", """{"file_path":"src/api/auth.ts","old_string":"export async function call(req) {\n  const res = await fetch(req)\n  return res\n}","new_string":"export async function call(req) {\n  let res = await fetch(req)\n  if (res.status === 401) {\n    await renew()\n    res = await fetch(req)\n  }\n  return res\n}"}"""),
            tool("w1", "Write", """{"file_path":"src/api/renew.ts","content":"export async function renew() {\n  const t = await post('/token')\n  store.set(t)\n}"}"""),
            ChatEntry("a1", "assistant-text", text = "Done: a 401 renews the token and retries once.", at = now - 500_000),
        ),
        suggestion = ChatSuggestion("Now test it on Windows too"),
    )

    @Test fun log() = shoot("chat3-log") { ChatScreen(ChatUi(log), none) }
    @Test @Config(qualifiers = TABLET) fun logTablet() = shoot("chat3-log-tablet") { ChatScreen(ChatUi(log), none) }

    @Test fun tools() = shoot("chat3-tools") { ChatScreen(ChatUi(tools, open = setOf("g:k1", "t1")), none) }
    @Test @Config(qualifiers = TABLET) fun toolsTablet() = shoot("chat3-tools-tablet") { ChatScreen(ChatUi(tools, open = setOf("g:k1", "t1")), none) }

    @Test fun diff() = shoot("chat3-diff") { ChatScreen(ChatUi(diff, open = setOf("e1", "w1")), none) }
    @Test @Config(qualifiers = TABLET) fun diffTablet() = shoot("chat3-diff-tablet") { ChatScreen(ChatUi(diff, open = setOf("e1", "w1")), none) }

    companion object {
        const val TABLET = "w820dp-h1180dp-xhdpi"
    }
}
