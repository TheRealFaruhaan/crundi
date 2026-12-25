package mv.obitech.crundi.ui.inbox

import android.content.ClipboardManager
import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.longClick
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.InboxItem
import mv.obitech.crundi.api.InboxLast
import mv.obitech.crundi.api.InboxList
import mv.obitech.crundi.api.InboxPage
import mv.obitech.crundi.api.InboxThread
import mv.obitech.crundi.api.InboxThreadList
import mv.obitech.crundi.api.InboxThreads
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.screens.FixedClock
import mv.obitech.crundi.ui.shell.LocalAppServices
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowToast

/** The Inbox (build spec 7c, 3.13): Copy, asking before a delete, a conversation's menu, and Open where it says something. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp", shadows = [InboxScreenTest.NoMagnifier::class])
class InboxScreenTest {
    /** Robolectric has no surface for the loupe a long press shows: it is left out, the selection is what is tested. */
    @org.robolectric.annotation.Implements(android.widget.Magnifier::class)
    class NoMagnifier {
        @org.robolectric.annotation.Implementation fun show(x: Float, y: Float) {}
        @org.robolectric.annotation.Implementation fun show(x: Float, y: Float, mx: Float, my: Float) {}
        @org.robolectric.annotation.Implementation fun dismiss() {}
        @org.robolectric.annotation.Implementation fun update() {}
    }

    @get:Rule val rule = createComposeRule()
    private val now = FixedClock.NOW
    private val talk = InboxThread("chat:c1", "chat", "Ship it", "crundi", "crundi", "c1", InboxLast("i1", now, "message", "**Done**"), unread = 1, count = 2)
    private val item = InboxItem("i1", now - 60_000, "message", "**Build finished**", "All *40* tests pass.", "crundi", "c1", "Ship it", thread = "chat:c1", link = "/chat/c1")

    private fun show(content: @Composable () -> Unit) = rule.setContent { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { content() } }
    private fun thread(item: InboxItem = this.item, thread: InboxThread? = talk, events: InboxThreadEvents = InboxThreadEvents()) = show {
        InboxThreadScreen(InboxThreadUi(item.thread, thread, InboxList().first(InboxPage(listOf(item), 0), limit = 30)), events, now)
    }

    @Test fun copyGivesTheWholeMessageAndSaysCopied() {
        thread()
        rule.onNodeWithText("Build finished").assertIsDisplayed()
        rule.onNodeWithContentDescription("Copy").performClick()
        rule.waitForIdle()
        val clip = ApplicationProvider.getApplicationContext<Context>().getSystemService(ClipboardManager::class.java).primaryClip!!
        assertEquals("Build finished\nAll 40 tests pass.", clip.getItemAt(0).text.toString())
        assertEquals("Copied", ShadowToast.getTextOfLatestToast())
    }

    @Test fun aMessageIsDeletedOnlyWhenSaidYes() {
        var gone: String? = null
        thread(events = InboxThreadEvents(onDelete = { gone = it.id }))
        // The bar's Delete is the conversation's; the message's own is the last.
        val at = rule.onAllNodesWithContentDescription("Delete").fetchSemanticsNodes().size - 1
        rule.onAllNodesWithContentDescription("Delete")[at].performClick()
        rule.onNodeWithText("Delete this message?").assertIsDisplayed()
        rule.runOnIdle { assertNull(gone) }
        rule.onNodeWithText("Cancel").performClick()
        rule.runOnIdle { assertNull(gone) }
        rule.onAllNodesWithContentDescription("Delete")[at].performClick()
        rule.onNodeWithText("Delete").performClick()
        rule.runOnIdle { assertEquals("i1", gone) }
    }

    /** A toolbar that only notes what it was asked to show: the selection's Copy, from a long press (F75). */
    private class Toolbar : androidx.compose.ui.platform.TextToolbar {
        var copy: (() -> Unit)? = null
        override val status get() = if (copy != null) androidx.compose.ui.platform.TextToolbarStatus.Shown else androidx.compose.ui.platform.TextToolbarStatus.Hidden
        override fun hide() { copy = null }
        override fun showMenu(rect: androidx.compose.ui.geometry.Rect, onCopyRequested: (() -> Unit)?, onPasteRequested: (() -> Unit)?, onCutRequested: (() -> Unit)?, onSelectAllRequested: (() -> Unit)?) { copy = onCopyRequested }
    }

    private fun selectsByLongPress(words: String, part: String) {
        val bar = Toolbar()
        show {
            CompositionLocalProvider(androidx.compose.ui.platform.LocalTextToolbar provides bar) {
                InboxThreadScreen(InboxThreadUi(item.thread, talk, InboxList().first(InboxPage(listOf(item), 0), limit = 30)), InboxThreadEvents(), now)
            }
        }
        rule.onNodeWithText(words, substring = true).performTouchInput { longClick(centerLeft + androidx.compose.ui.geometry.Offset(8f, 0f)) }
        rule.waitForIdle()
        val copy = bar.copy
        org.junit.Assert.assertNotNull("a long press on “$words” selects and offers Copy", copy)
        rule.runOnIdle { copy!!() }
        val clip = ApplicationProvider.getApplicationContext<Context>().getSystemService(ClipboardManager::class.java).primaryClip!!
        val got = clip.getItemAt(0).text.toString()
        org.junit.Assert.assertTrue("copied “$got”", got.isNotEmpty() && part.contains(got.trim()))
    }

    @Test fun aMessagesTitleIsSelectedByALongPress() = selectsByLongPress("Build finished", "Build finished")

    @Test fun aMessagesWordsAreSelectedByALongPress() = selectsByLongPress("tests pass", "All 40 tests pass.")

    @Test fun openIsLeftOutWhereTheConversationHasIt() {
        thread()
        // The bar's alone (an icon where it is narrow).
        rule.onAllNodesWithText("Open chat").assertCountEquals(0)
        rule.onAllNodesWithContentDescription("Open chat").assertCountEquals(1)
    }

    @Test fun openStaysWhereTheConversationHasNone() {
        thread(item.copy(thread = "system", chatId = ""), InboxThread("system", "system", "Crundi", ""))
        rule.onNodeWithText("Open chat").assertIsDisplayed()
        rule.onAllNodesWithContentDescription("Open chat").assertCountEquals(0)
    }

    @Test fun aConversationsMenu() {
        val did = ArrayList<String>()
        show {
            InboxThreadsScreen(
                InboxThreadsUi(InboxThreadList().loaded(InboxThreads(listOf(talk), 1))),
                InboxThreadsEvents(onRefresh = { did += "refresh" }, onOpenChat = { did += "chat" }, onMarkRead = { did += "read" }, onDelete = { did += "delete" }), now,
            )
        }
        rule.onNodeWithText("Done").assertIsDisplayed()          // the last message's words, without their marks
        rule.onNodeWithContentDescription("Refresh").performClick()
        rule.onNodeWithContentDescription("More for Ship it").performClick(); rule.onNodeWithText("Open chat").performClick()
        rule.onNodeWithContentDescription("More for Ship it").performClick(); rule.onNodeWithText("Mark read").performClick()
        rule.onNodeWithContentDescription("More for Ship it").performClick(); rule.onAllNodesWithText("Delete").onFirst().performClick()
        rule.onNodeWithText("Delete this conversation?").assertIsDisplayed()
        rule.runOnIdle { assertEquals(listOf("refresh", "chat", "read"), did) }
        rule.onNodeWithText("Delete").performClick()
        rule.runOnIdle { assertEquals(listOf("refresh", "chat", "read", "delete"), did) }
    }

    /** A project's conversation, and the project a chat's names, are by the project's name, never its alias. */
    @Test fun aProjectsConversationHasItsName() {
        val project = talk.copy(key = "project:harbour", kind = "project", title = "harbour", subtitle = "Project", project = "harbour")
        show {
            androidx.compose.runtime.CompositionLocalProvider(mv.obitech.crundi.ui.shell.LocalProjectNames provides mapOf("harbour" to "Harbour Watch")) {
                InboxThreadsScreen(InboxThreadsUi(InboxThreadList().loaded(InboxThreads(listOf(project, talk.copy(kind = "chat", subtitle = "harbour", project = "harbour")), 2))), InboxThreadsEvents(), now)
            }
        }
        rule.onNodeWithContentDescription("More for Harbour Watch").assertExists()
        assertEquals(2, rule.onAllNodesWithText("Harbour Watch", substring = true).fetchSemanticsNodes().size)
        assertEquals(0, rule.onAllNodesWithText("harbour", substring = false).fetchSemanticsNodes().size)
    }
}
