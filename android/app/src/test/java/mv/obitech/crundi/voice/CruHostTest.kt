package mv.obitech.crundi.voice

import android.content.Context
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.assertWidthIsEqualTo
import androidx.compose.ui.platform.testTag
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellScaffold
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Cru in the app on a tablet (O2, build spec 3.1 to 3.3): the mark opens Cru in its form and closes it again;
 * floating when not docked or when there is no room, a column with its splitter when docked; the dock and the
 * width kept on this device; a notification's ask taken once.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class CruHostTest {
    @get:Rule val compose = createComposeRule()
    private val ctx: Context get() = ApplicationProvider.getApplicationContext()
    private fun prefs() = ctx.getSharedPreferences(CruHostState.PREFS, Context.MODE_PRIVATE)

    @After fun clean() { prefs().edit().clear().commit(); CruUnread.set(0) }

    private fun draw(state: CruHostState) {
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default()) {
                val body = rememberCruBody(state)
                ShellScaffold(FakeServices.shellData, Area.Workbench, true, ShellCallbacks(onVoice = state::toggle), cru = CruShell(state, null, body)) { Text("content") }
            }
        }
    }

    @Test
    @Config(qualifiers = "w1000dp-h800dp")
    fun theMarkOpensFloatingCruAndClosesIt() {
        val s = CruHostState(prefs(), dock = false)
        draw(s)
        compose.onAllNodesWithContentDescription("Close (Esc)").assertCountEquals(0)
        compose.onNodeWithContentDescription("Talk to Cru").performClick()
        compose.waitForIdle()
        assertTrue(s.open)
        compose.onNodeWithContentDescription("Close (Esc)").assertExists()
        compose.onAllNodesWithContentDescription("Resize Cru").assertCountEquals(0)
        // Clicked while open, the mark closes it.
        compose.onNodeWithContentDescription("Talk to Cru").performClick()
        compose.waitForIdle()
        assertFalse(s.open)
        compose.onAllNodesWithContentDescription("Close (Esc)").assertCountEquals(0)
    }

    @Test
    @Config(qualifiers = "w1440dp-h900dp")
    fun dockedItIsAColumnWithItsSplitter() {
        val s = CruHostState(prefs(), open = true, dock = true)
        draw(s)
        compose.onNodeWithContentDescription("Resize Cru").assertExists()
        // Its close closes it, docked too.
        compose.onNodeWithContentDescription("Close (Esc)").performClick()
        compose.waitForIdle()
        assertFalse(s.open)
    }

    /** UAT F67 (F44's Android half): docked, Cru's header is the tab rows' 40 band, its centre level with the tabs'. */
    @Test
    @Config(qualifiers = "w1440dp-h900dp")
    fun dockedTheHeaderIsLevelWithTheTabRow() {
        draw(CruHostState(prefs(), open = true, dock = true))
        val tab = compose.onAllNodesWithText("Workbench", useUnmergedTree = true)[0].getBoundsInRoot()
        val head = compose.onNode(hasContentDescription("Cru: ", substring = true), useUnmergedTree = true).getBoundsInRoot()
        val tabMid = (tab.top + tab.bottom) / 2
        val headMid = (head.top + head.bottom) / 2
        assertEquals("the tab row's centre, 44 + 20", 64f, tabMid.value, 1f)
        assertEquals("Cru's header on the same line", tabMid.value, headMid.value, 1f)
    }

    @Test
    @Config(qualifiers = "w800dp-h1200dp")
    fun dockedWithNoRoomItFloatsAndTheButtonSaysWhy() {
        val s = CruHostState(prefs(), open = true, dock = true)
        draw(s)
        compose.onAllNodesWithContentDescription("Resize Cru").assertCountEquals(0)
        compose.onNodeWithContentDescription("Too narrow to dock").assertExists()
    }

    @Test
    @Config(qualifiers = "w1440dp-h900dp")
    fun theDockButtonMovesItAndIsKept() {
        val s = CruHostState(prefs(), open = true, dock = false)
        draw(s)
        compose.onNodeWithContentDescription("Dock as a side panel").performClick()
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Resize Cru").assertExists()
        assertTrue(prefs().getBoolean(CruHostState.PREF_DOCK, false))
        assertTrue(CruHostState(prefs()).dock)
        compose.onNodeWithContentDescription("Float").performClick()
        compose.waitForIdle()
        assertFalse(CruHostState(prefs()).dock)
    }

    @Test
    fun theWidthIsKeptWhenTheDragEnds() {
        val s = CruHostState(prefs())
        assertEquals(CruForms.DOCK_W, s.width)
        s.resize(450, save = false)
        assertEquals(CruForms.DOCK_W, CruHostState(prefs()).width)
        s.resize(450, save = true)
        assertEquals(450, CruHostState(prefs()).width)
    }

    /** O9: while Cru's screen shows (CruScreen's onScreen), the floating form grows from 400 to 580 wide. */
    @Test
    @Config(qualifiers = "w1280dp-h900dp")
    fun theFloatingFormGrowsForCrusScreen() {
        val s = CruHostState(prefs(), open = true, dock = false)
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default()) {
                val cru = CruShell(s, null) { _, _, m -> androidx.compose.foundation.layout.Box(m.testTag("cru-body")) }
                ShellScaffold(FakeServices.shellData, Area.Workbench, true, ShellCallbacks(onVoice = s::toggle), cru = cru) { Text("content") }
            }
        }
        compose.onNodeWithTag("cru-body").assertWidthIsEqualTo(CruFrame.FloatW)
        s.screen = true
        compose.waitForIdle()
        compose.onNodeWithTag("cru-body").assertWidthIsEqualTo(CruFrame.ScreenW)
        // Closing lets it go back.
        s.close()
        assertFalse(s.screen)
    }

    /** O2: with no main window in front, Hey Cru, Share and the side key open the full-screen Activity. */
    @Test
    fun withTheAppAwayTheActivityOpens() {
        assertFalse(CruAsks.inAppForm())
        assertFalse(CruAsks.openInApp())
        assertFalse(CruAsks.take())
    }

    @Test
    fun aShareIsReadAsTheActivityReadsIt() {
        val i = android.content.Intent(android.content.Intent.ACTION_SEND).putExtra(android.content.Intent.EXTRA_TEXT, "the list").putExtra(android.content.Intent.EXTRA_SUBJECT, "Groceries")
        val s = CruAsks.sharedOf(i)!!
        assertEquals("Groceries: the list", s.text)
        assertTrue(s.uris.isEmpty())
        assertEquals(null, CruAsks.sharedOf(android.content.Intent(android.content.Intent.ACTION_VIEW)))
        CruAsks.share(s)
        assertEquals(1, CruAsks.takeShares().size)
        assertTrue(CruAsks.takeShares().isEmpty())
    }

    @Test
    fun aNotificationsAskIsTakenOnce() {
        val before = CruAsks.wakes.value
        CruAsks.open()
        // Each ask is counted: a Cru already open and asleep wakes on it (Hey Cru, the side key).
        assertEquals(before + 1, CruAsks.wakes.value)
        assertTrue(CruAsks.take())
        assertFalse(CruAsks.take())
    }
    /** The mark says Cru is open, and floating, as its --bg3 and its ring show it (UAT F26). */
    @Test
    @Config(qualifiers = "w1000dp-h800dp")
    fun theMarkSaysCruIsOpenAndFloating() {
        val s = CruHostState(prefs(), dock = false)
        draw(s)
        val mark = compose.onNodeWithContentDescription("Talk to Cru")
        mark.assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.StateDescription))
        mark.performClick()
        compose.waitForIdle()
        mark.assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Cru open, floating"))
    }

    @Test
    @Config(qualifiers = "w1600dp-h1000dp")
    fun theMarkSaysCruIsOpenWhenDocked() {
        val s = CruHostState(prefs(), open = true, dock = true)
        draw(s)
        compose.onNodeWithContentDescription("Talk to Cru").assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Cru open"))
    }

    /** UAT F57: the web's words. */
    @Test
    @Config(qualifiers = "w1000dp-h800dp")
    fun theMarksWordsAreTheWebs() {
        assertEquals("Talk to Cru", mv.obitech.crundi.ui.shell.MarkState.label(0))
        assertEquals("Talk to Cru, 1 unheard", mv.obitech.crundi.ui.shell.MarkState.label(1))
        CruUnread.set(3)
        draw(CruHostState(prefs(), dock = false))
        compose.onNodeWithContentDescription("Talk to Cru, 3 unheard").assertExists()
    }

    /**
     * UAT F21: an activity started over the main window (VoiceActivity from a notification) is created after the
     * main window's onPause: for that moment it still counts as in front, and no longer once it has stopped.
     */
    @Test
    @Config(qualifiers = "w1000dp-h800dp")
    fun theHandOverSeesTheMainWindowItWasStartedOver() {
        val a = org.robolectric.Robolectric.buildActivity(androidx.activity.ComponentActivity::class.java).setup().get()
        CruAsks.front(a, resumed = true)
        assertTrue(CruAsks.inAppForm())
        assertTrue(CruAsks.handOver())
        CruAsks.front(a, resumed = false)
        assertFalse("paused: not in front for Hey Cru or the side key", CruAsks.inAppForm())
        assertTrue("but an activity started over it hands over", CruAsks.handOver())
        CruAsks.stopped(a)
        assertFalse(CruAsks.handOver())
    }

    @Test
    @Config(qualifiers = "w500dp-h800dp")
    fun aPhoneNeverHandsOver() {
        val a = org.robolectric.Robolectric.buildActivity(androidx.activity.ComponentActivity::class.java).setup().get()
        CruAsks.front(a, resumed = true)
        assertFalse(CruAsks.inAppForm())
        CruAsks.front(a, resumed = false)
        assertFalse(CruAsks.handOver())
        CruAsks.stopped(a)
    }

    /** UAT F21: a notification asks for the chat view: counted, so a Cru already composed switches to it. */
    @Test
    fun aChatAskIsCountedAndWakes() {
        val chats = CruAsks.chats.value
        val wakes = CruAsks.wakes.value
        CruAsks.openChat()
        assertEquals(chats + 1, CruAsks.chats.value)
        assertEquals(wakes + 1, CruAsks.wakes.value)
        assertTrue(CruAsks.take())
    }
}
