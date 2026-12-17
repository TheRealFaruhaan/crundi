package mv.obitech.crundi.ui.chats

import mv.obitech.crundi.api.model.ChatContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The chat's "…" sheet (build spec 3, 3.8): one order for the bubble, the phone and the compact page. */
class ChatMenuTest {
    private fun everything(inBubble: Boolean) = chatMenu(
        null, inBubble, rename = {}, bubble = {}, park = {}, close = {},
        openInMain = {}, stop = {}, secrets = {}, secretGrants = 2, aside = {}, plan = {}, letClaude = {}, pull = {}, putBubbleAway = {},
        textPx = { 13 }, setTextPx = {}, runsOn = "Runs on Studio PC · branch crundi/chat-1a2b",
        context = ChatContext(136_000, 1_000_000, 900_000),
        agents = {}, agentsCount = 3, agentsRunning = true, tasks = {}, tasksCount = 1, tasksRunning = false,
        scheduled = {}, scheduledCount = 2, enterSends = false, toggleEnter = {}, session = "1a2b3c4d", sessionCost = "\$0.4210 so far", copySession = {}, icon = {},
    )

    @Test fun theOrder() {
        assertEquals(
            listOf(
                "Runs on Studio PC · branch crundi/chat-1a2b",
                "Context", "Agents", "Background commands", "Show the plan", "Secrets for this chat", "Text size",
                "Scheduled messages", "Enter sends", "Copy session id", "Rename", "Let Claude name it", "Icon…",
                "Bring changes back", "Ask on the side", "Stop Claude", "Open in Crundi", "Put the bubble away", "Put away", "Close chat",
            ),
            everything(inBubble = true).map { it.label },
        )
        // Out of a bubble: Open as a bubble in its place, and no bubble rows.
        val main = everything(inBubble = false).map { it.label }
        assertEquals(main.indexOf("Icon…") + 1, main.indexOf("Open as a bubble"))
        assertFalse(main.contains("Open in Crundi") || main.contains("Put the bubble away"))
        assertEquals("Close chat", main.last())
    }

    @Test fun theRowsSay() {
        val rows = everything(inBubble = true).associateBy { it.label }
        assertTrue(rows.getValue("Runs on Studio PC · branch crundi/chat-1a2b").info)
        // Context is a row of information with its figure: it opens nothing.
        assertEquals(136_000L, rows.getValue("Context").meter?.tokens)
        assertEquals("3", rows.getValue("Agents").value)
        assertTrue(rows.getValue("Agents").dotLive)
        assertEquals("1", rows.getValue("Background commands").value)
        assertNull(rows.getValue("Background commands").dot)
        assertEquals("2", rows.getValue("Scheduled messages").value)
        // Enter sends is a switch that flips in place.
        assertEquals(false, rows.getValue("Enter sends").switch)
        assertTrue(rows.getValue("Enter sends").stay)
        assertEquals("When off, Enter makes a new line", rows.getValue("Enter sends").line2)
        // Context has the web's icon.
        assertEquals("layers", rows.getValue("Context").icon)
        // F90: Open as a bubble has its own icon, not Context's.
        assertEquals("message-circle", everything(inBubble = false).first { it.label == "Open as a bubble" }.icon)
        // F89: the cost's figure in mono, its words in Geist.
        assertTrue(rows.getValue("Copy session id").line2Figures)
        // 3.8: Copy session id after Enter sends, the id in mono at its end and the cost so far under it.
        val sid = rows.getValue("Copy session id")
        assertEquals("copy", sid.icon)
        assertEquals("1a2b3c4d", sid.value)
        assertEquals("\$0.4210 so far", sid.line2)
        assertFalse(sid.info)
        assertTrue(rows.getValue("Close chat").danger)
    }

    @Test fun aRowOnlyWhereItApplies() {
        val bare = chatMenu(null, false, {}, {}, {}, {}, context = ChatContext(0, 1_000_000, 0), agents = {}, agentsCount = 0, tasks = {}, tasksCount = 0)
        assertEquals(listOf("Rename", "Open as a bubble", "Put away", "Close chat"), bare.map { it.label })
    }

    /** Enter sends: off by default on a phone, on wider; what the person chose wins. */
    @Test fun enterSendsByDefault() {
        assertFalse(enterSendsPref(null, phone = true))
        assertTrue(enterSendsPref(null, phone = false))
        assertTrue(enterSendsPref("send", phone = true))
        assertFalse(enterSendsPref("newline", phone = false))
    }

    @Test fun theSessionWords() {
        assertEquals("1a2b3c4d · \$0.4210", chatSessionWords("1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809", 0.421))
        assertEquals("\$0.4210 so far", chatCostWords(0.421))
        assertNull(chatCostWords(0.0))
        assertEquals("When off, Enter makes a new line", ENTER_SENDS_WORDS)
    }

    /** 3.7.6: the composer folds its send-key toggle under 588 of its own width; then "…" carries Enter sends. */
    @Test fun enterSendsJoinsTheMenuWhenTheComposerFoldsIt() {
        assertTrue(chatSendKeysFolded(androidx.compose.ui.unit.Dp(560f)))
        assertTrue(chatSendKeysFolded(androidx.compose.ui.unit.Dp(600f)))
        assertFalse(chatSendKeysFolded(androidx.compose.ui.unit.Dp(700f)))
        // In a wide pane the composer stands in the 820 column: never folded.
        assertFalse(chatSendKeysFolded(androidx.compose.ui.unit.Dp(1600f)))
    }
}
