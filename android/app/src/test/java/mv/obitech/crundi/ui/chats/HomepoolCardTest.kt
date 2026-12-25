package mv.obitech.crundi.ui.chats

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import mv.obitech.crundi.Notifier
import mv.obitech.crundi.api.CrundiJson
import mv.obitech.crundi.api.model.ChatHomepoolRequest
import mv.obitech.crundi.api.model.HpRequest
import mv.obitech.crundi.ui.operations.answeredWhere
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * A homepool request answered in the chat (build spec 3, 3.14 and 6; H2, H3,
 * H5): the card's words against the fixture the web reads too
 * (scripts/fixtures/homepool-card.json; the copy in test resources is the
 * same file), the card's states, Settings' answered line, and the
 * notification's target.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class HomepoolCardTest {
    @get:Rule val compose = createComposeRule()

    private val fx: JsonObject by lazy {
        // Read as text with \r\n made \n: a Windows checkout gives the same cases.
        val text = javaClass.classLoader!!.getResource("homepool-card.json")!!.readText().replace("\r\n", "\n")
        CrundiJson.parseToJsonElement(text).jsonObject
    }
    private fun local(s: String, zone: ZoneId): Long =
        LocalDateTime.parse(s.replace(' ', 'T')).atZone(zone).toInstant().toEpochMilli()
    private fun JsonObject.s(k: String) = this[k]?.jsonPrimitive?.content.orEmpty()

    @Test fun wordsMatchTheSharedFixtureInEveryZone() {
        for (zone in listOf("UTC", "Indian/Maldives", "America/Los_Angeles", "Pacific/Kiritimati").map(ZoneId::of)) {
            for (c in fx["titles"]!!.jsonArray.map { it.jsonObject }) {
                val req = c["req"]!!.jsonObject
                assertEquals(c.s("title"), HomepoolWords.title(req.s("kind"), req.s("name")))
            }
            for (c in fx["until"]!!.jsonArray.map { it.jsonObject }) {
                assertEquals("until, ${c.s("name")} in $zone", c.s("words"), HomepoolWords.until(local(c.s("at"), zone), local(c.s("now"), zone), zone))
            }
            for (c in fx["answered"]!!.jsonArray.map { it.jsonObject }) {
                val e = withExpiry(c["entry"]!!.jsonObject, zone)
                assertEquals("answered, ${c.s("name")} in $zone", c.s("line"), HomepoolWords.answered(ChatHomepoolRequest.of(e), local(c.s("now"), zone), zone))
            }
        }
    }

    /** The fixture's expiresAt is a local time: made the epoch ms the server sends. */
    private fun withExpiry(e: JsonObject, zone: ZoneId): JsonObject {
        val d = e["decided"] as? JsonObject ?: return e
        val k = d["key"] as? JsonObject ?: return e
        val at = (k["expiresAt"] as? JsonPrimitive)?.takeIf { it.isString }?.content ?: return e
        val key = buildJsonObject { k.forEach { (n, v) -> put(n, v) }; put("expiresAt", JsonPrimitive(local(at, zone))) }
        val dec = buildJsonObject { d.forEach { (n, v) -> put(n, v) }; put("key", key) }
        return buildJsonObject { e.forEach { (n, v) -> put(n, v) }; put("decided", dec) }
    }

    private val req = ChatHomepoolRequest(
        requestId = "r1", kind = "chat", networks = listOf("home"), reason = "Read public posts as from home",
        choices = listOf("server" to "This server", "home" to "Home Wi-Fi", "pool" to "Standalone homepool"),
    )

    @Test fun aDraftStartsAsAsked() {
        assertEquals(listOf("home"), HomepoolDraft.of(req).networks)
        assertEquals(listOf("server"), HomepoolDraft.of(req.copy(networks = listOf("office"))).networks)
        assertEquals("never", HomepoolDraft.of(req).expiry)
    }

    @Test fun pendingCardOffersTheLimitsAndApprovesOnlyWithANetwork() {
        var draft = HomepoolDraft.of(req)
        val seen = mutableListOf<String>()
        compose.setContent {
            HomepoolCardView(req, 0L, draft, onDraft = { draft = it; seen += "draft" }, onApprove = { seen += "approve" }, onRefuse = { seen += "refuse" })
        }
        for (t in listOf("Homepool", "This chat asks for access", "Read public posts as from home", "Networks", "Expires", "Never", "Daily cap", "Fall back to the server", "Refuse")) {
            compose.onNodeWithText(t).assertExists()
        }
        compose.onNodeWithText("Approve").assertIsEnabled().performClick()
        compose.onNodeWithText("Refuse").performClick()
        assertEquals(listOf("approve", "refuse"), seen)
    }

    @Test fun noNetworkMeansNoApprove() {
        compose.setContent { HomepoolCardView(req, 0L, HomepoolDraft(networks = emptyList())) }
        compose.onNodeWithText("Approve").assertIsNotEnabled()
        compose.onNodeWithText("Pick at least one network").assertExists()
    }

    @Test fun aCapThatIsNotANumberMeansNoApprove() {
        compose.setContent { HomepoolCardView(req, 0L, HomepoolDraft(networks = listOf("home"), cap = "lots")) }
        compose.onNodeWithText("Approve").assertIsNotEnabled()
    }

    @Test fun theBrowserKindAsksOnlyWhoMayBrowse() {
        compose.setContent { HomepoolCardView(req.copy(kind = "browser"), 0L, HomepoolDraft(networks = emptyList())) }
        compose.onNodeWithText("This chat asks to browse through the PC browser’s homepool tabs").assertExists()
        compose.onNodeWithText("This chat").assertExists()
        compose.onNodeWithText("The whole project").assertExists()
        compose.onNodeWithText("Networks").assertDoesNotExist()
        compose.onNodeWithText("Approve").assertIsEnabled()
    }

    @Test fun answeredIsOneLine() {
        val done = req.copy(status = "refused", by = "approvals")
        compose.setContent { HomepoolCardView(done, 0L, HomepoolDraft.of(req)) }
        compose.onNodeWithText("Homepool request refused in Things waiting on you").assertExists()
        compose.onNodeWithText("Approve").assertDoesNotExist()
    }

    @Test fun settingsSaysWhereItWasAnswered() {
        val at = java.time.LocalDateTime.of(2026, 12, 23, 9, 50).atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
        val r = HpRequest("r1", status = "approved", decidedAt = at, decidedBy = "chat")
        // With the clock, as the web's: it stays true while the page stands.
        assertEquals(". Approved in the chat, 09:50", answeredWhere(r, at + 180_000))
        assertEquals(". Refused in Things waiting on you, 23 Dec, 09:50", answeredWhere(r.copy(status = "refused", decidedBy = "approvals"), at + 2 * 86_400_000L))
        assertEquals("", answeredWhere(r.copy(status = "pending"), 1_000L))
        assertEquals("", answeredWhere(r.copy(decidedBy = "", decidedAt = 0), 1_000L))
    }

    @Test fun theNotificationOpensTheAskingChat() {
        val p = JSONObject().put("url", "/#homepool").put("chat", JSONObject().put("id", "c1a2b3"))
        assertEquals("/chat/c1a2b3", Notifier.homepoolTarget(p))
        assertEquals("/settings/homepool", Notifier.homepoolTarget(JSONObject().put("url", "/#homepool")))
        assertNull(Notifier.homepoolTarget(JSONObject().put("url", "/chat/c1").put("chat", JSONObject().put("id", "c1"))))
        assertEquals("/settings/homepool", Notifier.homepoolTarget(JSONObject().put("url", "/#homepool").put("chat", JSONObject().put("id", "../x"))))
    }
}
