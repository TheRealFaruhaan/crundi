package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatAgent
import mv.obitech.crundi.api.model.ChatContext
import mv.obitech.crundi.api.model.ChatEntry
import mv.obitech.crundi.api.model.ChatSecretGrant
import mv.obitech.crundi.api.model.ChatWaitingOn
import mv.obitech.crundi.api.model.Secret
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatAgentsList
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatSecretsActions
import mv.obitech.crundi.ui.chats.ChatSecretsForm
import mv.obitech.crundi.ui.chats.ChatSecretsPopover
import mv.obitech.crundi.ui.chats.ChatSheet
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.shell.Host
import org.junit.Test
import org.robolectric.annotation.Config
import java.time.Instant

/**
 * The chat's own screens of build spec 3 (6.2's chat3-wait, chat3-agents,
 * chat3-agent, chat3-secrets, chat3-sheet, chat3-bubble, chat3-pull), each on
 * a phone and, as "-tablet", 820 wide.
 */
class Chat3ChatScreens : ScreenshotTest() {
    private companion object { const val TABLET = Chat3CardScreens.TABLET }
    private val none = object : ChatActions {}
    private val pane = FakeApi.state.chats("crundi").first()
    private val now = FixedClock.NOW

    private fun agent(id: String, description: String, type: String, status: String = "running", step: String = "", tokens: Long = 0, startedAgo: Long = 0, ranFor: Long = 0, kind: String = ChatAgentsList.AGENT, messages: List<ChatEntry> = emptyList()) = ChatAgent(
        id, kind = kind, description = description, subagentType = type, status = status, step = step, messages = messages,
        endedAt = if (status == "running") 0 else now - startedAgo + ranFor,
        raw = buildJsonObject {
            if (tokens > 0) put("usage", buildJsonObject { put("total_tokens", tokens) })
            if (startedAgo > 0) put("startedAt", JsonPrimitive(now - startedAgo))
        },
    )
    private val agents = listOf(
        agent("ag1", "Find every place the chat icon is drawn", "Explore", step = "Reading Workbench.kt", tokens = 18_200, startedAgo = 42_000,
            messages = listOf(
                ChatEntry("m1", "assistant-text", text = "I'll look through the workbench and the chat for every title."),
                ChatEntry("m2", "tool", toolName = "Grep", input = kotlinx.serialization.json.buildJsonObject { put("pattern", "paneHead") }, status = "done"),
            )),
        agent("ag2", "Check the menu's order against 3.8", "general-purpose", step = "Comparing the rows", tokens = 6_400, startedAgo = 75_000),
        agent("ag3", "Read the design system's popover", "Explore", status = "completed", tokens = 9_100, startedAgo = 400_000, ranFor = 64_000),
        agent("ag4", "Run the unit tests", "general-purpose", status = "failed", tokens = 850, startedAgo = 600_000, ranFor = 12_000),
        agent("t1", "npm run check", "", kind = ChatAgentsList.TASK, startedAgo = 130_000),
    ).associateBy { it.toolUseId }

    private fun working() = FakeApi.chat().copy(status = "running", exitCode = null, state = AgentState.Working, workingSince = now - 42_000, agents = agents, context = ChatContext(136_000, 1_000_000, 900_000), totalCostUsd = 0.421)
    private fun ui(sheet: ChatSheet? = null, bubble: Boolean = false) = ChatUi(working(), pane = pane, sheet = sheet, isBubble = bubble, secretsOk = true, secretGrants = 2, asideOk = true, iconsOk = true)

    private fun inMin(m: Long) = Instant.ofEpochMilli(now + m * 60_000).toString()
    private val grants = listOf(ChatSecretGrant("s1", "PLAY_UPLOAD_KEY", expiresAt = inMin(42)), ChatSecretGrant("s2", "GITHUB_TOKEN", untilChatEnds = true))
    private val secrets = listOf(Secret("s1", "PLAY_UPLOAD_KEY"), Secret("s2", "GITHUB_TOKEN"), Secret("s3", "CLOUDFLARE_API_TOKEN"), Secret("s4", "OPENAI_KEY"))

    private val waiting = ChatWaitingOn("permission", "Waiting for you: allow npm test -- --grep chat", more = 1)

    // ─── A homepool request in the chat (3.14), the wait line pointing at it, and the chat's icon in the header (3.13) ───
    private val homepool = ChatEntry.from(mv.obitech.crundi.api.CrundiJson.parseToJsonElement(
        """{"id":"h1","kind":"homepool","at":${'$'}now,"requestId":"r1","req":{"kind":"software","name":"scraper","networks":["home"],"reason":"Needs a home address to read the shop's prices","project":"crundi"},
           "networks":[{"id":"home","name":"Home Wi-Fi"},{"id":"office","name":"Office"},{"id":"server","name":"Server"}],"status":"pending"}""",
    ) as kotlinx.serialization.json.JsonObject)
    @Composable private fun Homepool() {
        val c = working().copy(
            state = AgentState.Waiting, workingSince = 0, icon = mv.obitech.crundi.api.model.ChatIcon("rocket"),
            messages = working().messages + homepool,
            waitingOn = ChatWaitingOn("homepool", "Waiting for you: homepool access", kotlinx.serialization.json.JsonObject(mapOf("entryId" to JsonPrimitive("h1")))),
        )
        ChatScreen(ui().copy(chat = c), none)
    }
    @Test fun homepoolInAChat() = shot("chat3-homepool-chat") { Homepool() }
    @Test @Config(qualifiers = TABLET) fun homepoolInAChatTablet() = shot("chat3-homepool-chat-tablet") { Homepool() }

    // ─── What it waits on ───
    @Composable private fun Wait() = ChatScreen(ui().copy(chat = working().copy(waitingOn = waiting)), none)
    @Test fun waitLine() = shot("chat3-wait") { Wait() }
    @Test @Config(qualifiers = TABLET) fun waitLineTablet() = shot("chat3-wait-tablet") { Wait() }

    // ─── Agents: the phone's sheet, the tablet's popover under the header's button ───
    @Test fun agentsList() = shot("chat3-agents") { ChatScreen(ui(ChatSheet.Agents(ChatAgentsList.AGENT)), none) }
    /** Wider, the list floats under its header button; a picture cannot hold a popup window, so the panel is drawn where it stands. */
    @Composable private fun Under(content: @Composable (Modifier) -> Unit) = Box(Modifier.fillMaxSize()) {
        ChatScreen(ui(), none)
        DsTheme { content(Modifier.align(Alignment.TopEnd).padding(top = 52.dp, end = 8.dp)) }
    }
    @Test @Config(qualifiers = TABLET) fun agentsListTablet() = shot("chat3-agents-tablet") {
        Under { m -> mv.obitech.crundi.ui.chats.ChatAgentsPopover(ChatAgentsList.AGENT, agents, {}, {}, {}, {}, floating = false, modifier = m) }
    }
    @Test fun commandsList() = shot("chat3-commands") { ChatScreen(ui(ChatSheet.Agents(ChatAgentsList.TASK)), none) }
    @Test fun agentView() = shot("chat3-agent") { ChatScreen(ui(ChatSheet.Agent("ag1")), none) }
    @Test @Config(qualifiers = TABLET) fun agentViewTablet() = shot("chat3-agent-tablet") { ChatScreen(ui(ChatSheet.Agent("ag1")), none) }

    // ─── Secrets for this chat ───
    @Composable private fun Secrets(form: ChatSecretsForm) = ChatScreen(ui(ChatSheet.Secrets), none, secretsSheet = { ChatSecretsPopover(form, now, ChatSecretsActions()) })
    private val list = ChatSecretsForm(grants = grants, secrets = secrets)
    private val adding = ChatSecretsForm(grants = grants, secrets = secrets, chosen = listOf("s3"), pins = mapOf("s3" to "4829"), duration = "8h", adding = true)
    @Test fun secrets() = shot("chat3-secrets") { Secrets(list) }
    @Test @Config(qualifiers = TABLET) fun secretsTablet() = shot("chat3-secrets-tablet") { Under { m -> mv.obitech.crundi.ui.chats.ChatSecretsCard(list, now, ChatSecretsActions(), m) } }
    @Test fun secretsForm() = shot("chat3-secrets-form") { Secrets(adding) }
    @Test @Config(qualifiers = TABLET) fun secretsFormTablet() = shot("chat3-secrets-form-tablet") { Under { m -> mv.obitech.crundi.ui.chats.ChatSecretsCard(adding, now, ChatSecretsActions(), m) } }

    // ─── The "…" sheet (3.8) ───
    @Test fun sheet() = shot("chat3-sheet") { ChatScreen(ui(ChatSheet.Menu), none) }
    @Test @Config(qualifiers = TABLET) fun sheetTablet() = shot("chat3-sheet-tablet") { ChatScreen(ui(ChatSheet.Menu), none) }
    @Test fun sheetInABubble() = shot("chat3-bubble-sheet", host = object : Host { override val isBubble = true }) { ChatScreen(ui(ChatSheet.Menu, bubble = true), none) }

    // ─── The bubble: Back, picture, title with the chat icon, state with timer, "…" with its mark ───
    @Test fun bubble() = shot("chat3-bubble", host = object : Host { override val isBubble = true }) { ChatScreen(ui(bubble = true), none) }
    @Test @Config(qualifiers = TABLET) fun bubbleTablet() = shot("chat3-bubble-tablet", host = object : Host { override val isBubble = true }) { ChatScreen(ui(bubble = true), none) }

    // ─── Pull up: the ring under the last message, two thirds of the way (drawn where the log puts it) ───
    @Composable private fun Pull() = androidx.compose.runtime.CompositionLocalProvider(mv.obitech.crundi.ui.chats.LocalChatPullPreview provides 0.66f) {
        ChatScreen(ui(), none)
    }
    @Test fun pull() = shot("chat3-pull") { Pull() }
    @Test @Config(qualifiers = TABLET) fun pullTablet() = shot("chat3-pull-tablet") { Pull() }

    // ─── A chat in a workbench pane: the pane's header has the chat icon, "Working 0:42", the Agents and Commands buttons ───
    @Composable private fun Pane() {
        val p = pane.copy(icon = mv.obitech.crundi.api.model.ChatIcon("bug", "green"), workingSince = now - 42_000)
        val v = mv.obitech.crundi.ui.workbench.PaneView("t:" + p.id, mv.obitech.crundi.ui.workbench.PaneKind.Chat, p.title, AgentState.Working, pane = p)
        androidx.compose.runtime.remember { mv.obitech.crundi.ui.chats.ChatHeads.put(p.id, mv.obitech.crundi.ui.chats.ChatHeadFacts(agents = agents, context = ChatContext(136_000, 1_000_000, 900_000))) }
        Box(Modifier.fillMaxSize().padding(4.dp)) {
            mv.obitech.crundi.ui.workbench.PaneFrame(v, mv.obitech.crundi.ui.workbench.PaneActions.None, Modifier.fillMaxSize(), focused = true) {
                androidx.compose.runtime.CompositionLocalProvider(mv.obitech.crundi.ui.workbench.LocalPane provides mv.obitech.crundi.ui.workbench.PaneInfo(v.key, mv.obitech.crundi.ui.workbench.PaneKind.Chat)) {
                    ChatScreen(ChatUi(working(), pane = p, inPane = true), none)
                }
            }
        }
    }
    @Test fun inAPane() = try { shot("chat3-pane") { Pane() } } finally { mv.obitech.crundi.ui.chats.ChatHeads.drop(pane.id) }
    @Test @Config(qualifiers = TABLET) fun inAPaneTablet() = try { shot("chat3-pane-tablet") { Pane() } } finally { mv.obitech.crundi.ui.chats.ChatHeads.drop(pane.id) }

    /** A picture with the chat fixture's show_image drawn from a real picture (F25). */
    private fun shot(name: String, host: mv.obitech.crundi.ui.shell.Host = mv.obitech.crundi.ui.shell.Host.None, content: @androidx.compose.runtime.Composable () -> Unit) =
        shoot(name, RealFixtures.chatServices(), host, content)
}
