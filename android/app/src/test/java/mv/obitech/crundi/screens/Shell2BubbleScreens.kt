package mv.obitech.crundi.screens

import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.api.model.ChatPlan
import mv.obitech.crundi.api.model.FactoryRole
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatSheet
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.chats.chatHead
import mv.obitech.crundi.ui.chats.chatMenuRows
import mv.obitech.crundi.ui.chats.chatSubLine
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.shell.Host
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The bubble's header and its "…" sheet (build spec 3.13, Q20), as the
 * compact chat page has them: Back ("Put the bubble away"), the project's
 * picture, the title over the state dot and "project · PC · state", then
 * "…"; the sheet is Q20's one list, each row only where it applies.
 */
class Shell2BubbleScreens : ScreenshotTest() {
    private val noChat = object : ChatActions {}
    private val bubbleHost = object : Host { override val isBubble = true }
    private val studio = ChatPc(where = "worker:w1", name = "Studio PC", online = true, branch = "pc/studio-pc/d11dcb57")

    /** A chat at work on a PC, its title typed by the person, with every row of the sheet that can apply. */
    private fun everything(): ChatUi {
        val row = FakeApi.state.chats("crundi").first().copy(where = "worker:w1", pc = studio, titleBy = "person")
        val chat = FakeApi.chat(0).copy(state = AgentState.Working, plan = ChatPlan("## Plan\n1. Read the parser\n2. Fix the 401 renewal", status = "proposed"))
        return ChatUi(chat, pane = row, isBubble = true, secretsOk = true, secretGrants = 2, asideOk = true, titleMine = true, titleOffer = true)
    }

    /** A factory's chat: "Part of a factory · Open the live graph" under the header. */
    private fun director(): ChatUi = everything().let { u -> u.copy(pane = u.pane!!.copy(factory = FactoryRole("run_mxmwzwlj2c25f6", "Director"))) }

    @Test fun header() = shoot("shell2-bubble-header", host = bubbleHost) { ChatScreen(director(), noChat) }

    @Test fun headerIdle() = shoot("shell2-bubble-header-idle", host = bubbleHost) { ChatScreen(ChatUi(FakeApi.chat(0), pane = FakeApi.state.chats("crundi").first(), isBubble = true), noChat) }

    @Test fun menu() = shoot("shell2-bubble-menu", host = bubbleHost) { ChatScreen(everything().copy(sheet = ChatSheet.Menu), noChat) }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun headerTablet() = shoot("shell2-bubble-header-tablet", host = bubbleHost) { ChatScreen(director(), noChat) }

    @Test @Config(qualifiers = "+w1000dp-h800dp")
    fun menuTablet() = shoot("shell2-bubble-menu-tablet", host = bubbleHost) { ChatScreen(everything().copy(sheet = ChatSheet.Menu), noChat) }

    @Test fun theSheetIsQ20sOneList() {
        var px = 13
        val q20 = listOf("Show the plan", "Secrets for this chat", "Text size", "Rename", "Let Claude name it", "Bring changes back", "Ask on the side", "Stop Claude", "Open in Crundi", "Put the bubble away", "Put away", "Close chat")
        val all = chatMenuRows(everything(), noChat, { px }, { px = it }).map { it.label }
        assertEquals(q20, all.filter { it in q20 })
        // Build spec 3's 3.8 adds Scheduled messages and Enter sends between Text size and Rename.
        assertEquals(listOf("Text size", "Scheduled messages", "Enter sends", "Rename"), all.filter { it in setOf("Text size", "Scheduled messages", "Enter sends", "Rename") })
        assertEquals(all.indexOf("Text size") + 1, all.indexOf("Scheduled messages"))
        // Text size, as the compact page's: "13 px", opening A− Smaller, A+ Larger, Reset to 13 px.
        val size = chatMenuRows(everything(), noChat, { px }, { px = it }).first { it.label == "Text size" }
        assertEquals("13 px", size.value)
        val (title, sub) = size.sub!!()
        assertEquals("Text size \u00B7 13 px", title)
        assertEquals(listOf("A\u2212 Smaller", "A+ Larger", "Reset to 13 px"), sub.map { it.label })
        sub[1].onClick(); assertEquals(14, px)
        sub[2].onClick(); assertEquals(13, px)
        // Inside a workbench pane the pane's own A−/A+ applies: no row.
        assertFalse("Text size" in chatMenuRows(everything(), noChat).map { it.label })
        val rows = chatMenuRows(everything(), noChat)
        assertEquals("2", rows.first { it.label == "Secrets for this chat" }.value)
        assertEquals("Tap again to stop Claude", rows.first { it.label == "Stop Claude" }.armed)
        val close = rows.last()
        assertTrue(close.danger && close.armed == "Tap again to close the chat")
        // Out of the bubble: Open as a bubble (after Let Claude name it, Q11) instead of Open in Crundi, and no bubble to put away.
        val main = chatMenuRows(everything().copy(isBubble = false), noChat).map { it.label }
        assertEquals(main.indexOf("Let Claude name it") + 1, main.indexOf("Open as a bubble"))
        assertFalse("Open in Crundi" in main || "Put the bubble away" in main)
        // A factory's chat is not closed from here; idle, nothing to stop; no plan, no PC: neither row.
        val quiet = chatMenuRows(ChatUi(FakeApi.chat(0), pane = FakeApi.state.chats("crundi").first(), isBubble = true), noChat).map { it.label }
        assertFalse("Stop Claude" in quiet || "Show the plan" in quiet || "Bring changes back" in quiet || "Secrets for this chat" in quiet)
        assertFalse("Close chat" in chatMenuRows(director(), noChat).map { it.label })
    }

    @Test fun theHeaderSaysTheStateAsTheCompactPageDoes() {
        assertEquals(DsDotKind.Ok, chatHead(AgentState.Working, exited = false, asleep = false, waking = false).dot)
        assertTrue(chatHead(AgentState.Working, exited = false, asleep = false, waking = false).live)
        assertEquals("Needs input", chatHead(AgentState.NeedsInput, exited = false, asleep = false, waking = false).word)
        assertEquals(DsDotKind.Warn, chatHead(AgentState.Waiting, exited = false, asleep = false, waking = false).dot)
        assertFalse(chatHead(AgentState.Idle, exited = false, asleep = false, waking = false).live)
        assertNull(chatHead(AgentState.Idle, exited = true, asleep = false, waking = false).dot)
        assertEquals(DsDotKind.Parked, chatHead(AgentState.Idle, exited = false, asleep = true, waking = false).dot)
        assertEquals("crundi · on Studio PC · Working", chatSubLine("crundi", studio, pulling = false, word = "Working"))
        assertEquals("crundi · bringing back from Studio PC · PC offline", chatSubLine("crundi", studio.copy(online = false), pulling = true, word = ""))
        assertEquals("Idle", chatSubLine("", null, pulling = false, word = ""))
    }
}
