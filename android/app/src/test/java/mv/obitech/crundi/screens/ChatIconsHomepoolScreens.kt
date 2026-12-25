package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.model.ApprovalItem
import mv.obitech.crundi.api.model.Approvals
import mv.obitech.crundi.api.model.ChatHomepoolRequest
import mv.obitech.crundi.api.model.ChatIcon
import mv.obitech.crundi.ui.chats.ApprovalsActions
import mv.obitech.crundi.ui.chats.ApprovalsScreen
import mv.obitech.crundi.ui.chats.ApprovalsState
import mv.obitech.crundi.ui.chats.ChatIconBody
import mv.obitech.crundi.ui.chats.ChatIconSheet
import mv.obitech.crundi.ui.chats.HomepoolCardView
import mv.obitech.crundi.ui.chats.HomepoolDraft
import mv.obitech.crundi.ui.ds.DsPopoverPanel
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Phase 3, part X (docs/build/redesign-3.md 3.13, 3.14): the chat icon picker
 * and a homepool request's card in the chat, pending and answered, and its
 * row in "Waiting on you", on a phone and at tablet width.
 */
class ChatIconsHomepoolScreens : ScreenshotTest() {
    private val now = FixedClock.NOW
    private val nets = listOf("server" to "This server", "home" to "Home Wi-Fi", "pool" to "Standalone homepool")
    private val asked = ChatHomepoolRequest(
        requestId = "r1", kind = "chat", networks = listOf("home"), choices = nets,
        reason = "To read the public posts as a visitor from home would; the site refuses data-centre addresses.",
    )

    // ─── The picker ──────────────────────────────────────────────────────

    /** The phone: a bottom sheet over the chat, Recent first, the chat's rocket picked. */
    @Test fun picker() = shoot("chat3-icon-picker") {
        DsTheme { Box(Modifier.fillMaxSize().background(DsColors.Bg0)) }
        ChatIconSheet(expanded = true, current = ChatIcon("rocket"), onPick = {}, onDismiss = {}, recent = listOf("bug", "rocket", "database"))
    }

    @Test fun pickerSearch() = shoot("chat3-icon-picker-search") {
        DsTheme { Box(Modifier.fillMaxSize().background(DsColors.Bg0)) }
        ChatIconSheet(expanded = true, current = null, onPick = {}, onDismiss = {}, initialQuery = "da")
    }

    /** At tablet width it is a popover by the "…" it came from: drawn here as its panel, where it stands. */
    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun pickerTablet() = shoot("chat3-icon-picker-tablet") {
        DsTheme {
            Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(24.dp), contentAlignment = Alignment.TopEnd) {
                DsPopoverPanel("Chat icon") { ChatIconBody(current = ChatIcon("rocket"), onPick = {}, recent = listOf("bug", "rocket", "database")) }
            }
        }
    }

    // ─── The homepool card ───────────────────────────────────────────────

    @Composable
    private fun Cards() = DsTheme {
        Column(
            Modifier.fillMaxSize().background(DsColors.Bg0).verticalScroll(rememberScrollState()).padding(DsDimens.S4),
            verticalArrangement = Arrangement.spacedBy(DsDimens.S3),
        ) {
            Box(Modifier.widthIn(max = 640.dp).fillMaxWidth().align(Alignment.CenterHorizontally)) {
                Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                    Label("Waiting: as the chat asked")
                    HomepoolCardView(asked, now, HomepoolDraft.of(asked))
                    Label("Limits set: two networks, 7 days, 200 MB a day, the server as fallback")
                    HomepoolCardView(asked, now, HomepoolDraft(listOf("home", "pool"), expiry = "7d", cap = "200", fallback = true))
                    Label("A software key, Approve on its way")
                    HomepoolCardView(asked.copy(kind = "software", name = "insta-scraper"), now, HomepoolDraft.of(asked), busy = "approve")
                    Label("Browsing through the PC browser")
                    HomepoolCardView(asked.copy(kind = "browser", reason = "To log in to the dashboard as you"), now, HomepoolDraft(emptyList(), scope = "project"))
                    Label("Answered here")
                    HomepoolCardView(asked.copy(status = "approved", by = "chat", keyNetworks = listOf("home"), expiresAt = now + 86_400_000L), now, HomepoolDraft.of(asked))
                    Label("Answered in Settings")
                    HomepoolCardView(asked.copy(status = "refused", by = "settings"), now, HomepoolDraft.of(asked))
                }
            }
        }
    }

    @Composable
    private fun Label(text: String) = Text(text, style = DsType.Meta)

    @Test fun card() = shoot("chat3-homepool") { Cards() }

    @Test @Config(qualifiers = "+w1000dp-h1400dp")
    fun cardTablet() = shoot("chat3-homepool-tablet") { Cards() }

    // ─── Waiting on you ─────────────────────────────────────────────────

    private val inbox = ApprovalsState(Approvals(listOf(
        ApprovalItem("r1", source = "homepool", title = "Homepool: access for Scrape the listings", detail = "To read the public posts as a visitor from home would", project = "atlas", sessionId = "c1", kind = "chat", createdAt = JsonPrimitive(now - 60_000)),
        ApprovalItem("p1", source = "chat", title = "Bash: npm publish", project = "atlas", sessionId = "c2", createdAt = JsonPrimitive(now - 30_000)),
    ), 2))

    @Test fun approvals() = shoot("chat3-homepool-approvals") { ApprovalsScreen(inbox, object : ApprovalsActions {}) }
}
