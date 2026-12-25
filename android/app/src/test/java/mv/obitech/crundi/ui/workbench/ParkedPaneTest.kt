package mv.obitech.crundi.ui.workbench

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.foundation.layout.width
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.isFocused
import mv.obitech.crundi.ui.chats.peekComposerUi
import mv.obitech.crundi.ui.ds.DsPeekStrip
import mv.obitech.crundi.ui.ds.PEEK_HINT
import mv.obitech.crundi.ui.ds.PEEK_STRIP_HINT
import mv.obitech.crundi.ui.ds.dsGhostLead
import mv.obitech.crundi.ui.theme.DsDimens
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.File
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ParkedGauge
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.chats.chatHead
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.CrundiTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The parked pane and the asleep chat (build spec 4, 3.1 and 3.2): the card's buttons by the conversation's
 * length and kind, the busy echo and the dead buttons, the alert line, the folds at 330 and 210, Peek with the
 * composer and Hide, the header's words (O5), and nothing in it that moves on its own.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w390dp-h844dp")
class ParkedPaneTest {
    @get:Rule val compose = createComposeRule()

    private val now = 1_800_000_000_000L
    private fun row(paneKind: String = "ui", has: Boolean = true, tokens: Long = 40_000, long: Boolean = false, shell: Boolean = false) = Pane(
        "p1", "crundi", "Old", kind = "parked", status = "parked", paneKind = paneKind, reason = "idle", parkedAt = now - 3_600_000,
        hasSession = has, tokens = tokens, shellOnly = shell, gauge = ParkedGauge(tokens, "claude-opus-5-5", "Opus 5.5", 1_000_000, 367_000).takeIf { has },
        long = buildJsonObject { put("tokens", long) },
    )

    private val pressed = ArrayList<String>()

    private fun show(p: Pane, height: Int = 600, busy: String? = null, error: String? = null, width: Int? = null) {
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalInspectionMode provides true) {
                    Box((if (width != null) Modifier.width(width.dp) else Modifier.fillMaxWidth()).height(height.dp)) { ParkedBody(p, { pressed += it }, busy = busy, error = error, now = now) }
                }
            }
        }
    }

    private fun gauge(said: String) = compose.onNodeWithContentDescription(said, substring = true).getUnclippedBoundsInRoot().let { object { val height = it.bottom - it.top } }
    private fun left(text: String) = compose.onNodeWithText(text).getUnclippedBoundsInRoot().left
    private fun top(text: String) = compose.onNodeWithText(text).getUnclippedBoundsInRoot().top
    private fun placed(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().any { it.layoutInfo.isPlaced }
    private fun clickLabel(text: String) = compose.onNodeWithText(text).fetchSemanticsNode().config[SemanticsActions.OnClick].label
    private fun shown(text: String, substring: Boolean = false) = compose.onAllNodesWithText(text, substring = substring).fetchSemanticsNodes().isNotEmpty()

    @Test fun aShortChatOffersAllThreeResumeFirst() {
        show(row())
        assertTrue(shown("Closed while idle") && shown("1 hour ago") && shown("Resume picks up this conversation") && shown("Peek"))
        assertTrue(left("Resume") < left("Compact and resume"))
        assertTrue(shown("New session"))
        assertFalse("no note under 100k", shown("A long conversation", substring = true))
        compose.onNodeWithText("Compact and resume").performClick()
        assertEquals(listOf("compact"), pressed)
    }

    @Test fun aLongChatKeepsTheOrderAndSaysWhy() {
        show(row(tokens = 123_900, long = true))
        assertTrue(left("Resume") < left("Compact and resume"))
        assertTrue(shown("A long conversation", substring = true))
        assertTrue(gauge("123.9k tokens of 1M, Opus 5.5. Long from 100k. Auto-compact at 367k").height > 24.dp)
    }

    @Test fun aTerminalAndAShell() {
        show(row(paneKind = "terminal"))
        assertTrue(shown("Resume picks up this conversation in the terminal") && shown("New session"))
        assertFalse(shown("Compact and resume") || shown("Peek"))
    }

    @Test fun aShellOffersOnlyResume() {
        show(row(paneKind = "terminal", has = false, shell = true))
        assertTrue(shown("Resume opens a new shell in the same folder") && shown("Resume"))
        assertFalse(shown("New session") || shown("Compact and resume") || shown("tokens", substring = true))
    }

    @Test fun busyEchoesAndTheOthersAreDead() {
        show(row(tokens = 123_900, long = true), busy = "compact")
        assertTrue(shown("Compacting…"))
        compose.onNodeWithText("Resume").assertIsNotEnabled()
        compose.onNodeWithText("New session").assertIsNotEnabled()
        compose.onNodeWithText("Peek").assertIsNotEnabled()
    }

    @Test fun aFailurePutsTheButtonsBackAndSaysWhy() {
        show(row(), error = "Could not resume it: disk full")
        assertTrue(shown("Could not resume it: disk full"))
        compose.onNodeWithText("Resume").assertIsEnabled()
    }

    @Test fun foldsAt330And210() {
        show(row(tokens = 123_900, long = true), height = 330)
        assertTrue(shown("Resume picks up this conversation"))
        assertTrue(shown("Resuming reloads all of it", substring = true))
    }

    @Test fun under330TheWhatGoesAndTheNoteIsOneLine() {
        show(row(tokens = 123_900, long = true), height = 329)
        assertFalse(shown("Resume picks up this conversation"))
        assertTrue(shown("A long conversation"))
        assertFalse(shown("Resuming reloads all of it", substring = true))
        assertTrue("the gauge keeps its head", gauge("123.9k tokens").height > 24.dp)
    }

    @Test fun under210TheGaugeLosesItsHeadAndTheButtonsStayInARow() {
        show(row(tokens = 123_900, long = true), height = 209)
        assertFalse(shown("A long conversation", substring = true))
        assertTrue("the gauge is its cells alone", gauge("123.9k tokens").height < 20.dp)
        // New session is the plus alone, named for a screen reader; all three on one row.
        assertFalse(shown("New session"))
        val plus = compose.onNodeWithContentDescription("New session").getUnclippedBoundsInRoot()
        assertEquals(top("Resume"), plus.top)
        assertEquals(top("Resume"), top("Compact and resume"))
        assertEquals(DsDimens.HSm.value, (plus.right - plus.left).value, 0.5f)
        compose.onNodeWithContentDescription("New session").performClick()
        assertEquals(listOf("new"), pressed)
    }

    @Test fun theWhenStandsBesideTheWhyWhenItFits() {
        show(row().copy(reason = "restart"), width = 390)
        assertTrue(placed("Closed when Crundi restarted") && placed("1 hour ago"))
    }

    @Test fun theWhenIsLeftOutWholeWhenItDoesNotFit() {
        // Narrow: the why keeps its words, the when goes whole (never "1 ho…").
        show(row().copy(reason = "restart"), width = 250)
        assertTrue(placed("Closed when Crundi restarted"))
        assertFalse(placed("1 hour ago"))
    }

    /** The Director's ruling on F31: the why tells the when too, so a when left out stays heard (the web's why tooltip). */
    @Test fun theWhyTellsTheWhenItLeftOut() {
        show(row().copy(reason = "restart"), width = 250)
        assertFalse(placed("1 hour ago"))
        compose.onNodeWithContentDescription("Closed when Crundi restarted, 1 hour ago").assertExists()
    }

    @Test fun theWhyTellsTheWhenBesideItToo() {
        show(row().copy(reason = "restart"), width = 390)
        assertTrue(placed("1 hour ago"))
        compose.onNodeWithContentDescription("Closed when Crundi restarted, 1 hour ago").assertExists()
        // No when known: the why alone.
        assertEquals("Closed while idle", mv.obitech.crundi.ui.ds.ParkedCardModel.of(row().copy(parkedAt = 0), now).whyLabel)
    }

    @Test fun newSessionStartingARowStandsOnTheContentsEdge() {
        // At a phone's width the three do not fit one row: New session wraps under Resume, its plus under
        // Resume's left border (owner, 13 Dec), the ghost's padding reaching out into the card's margin.
        show(row(), width = 340)
        assertTrue(top("New session") > top("Resume"))
        assertEquals((left("Resume") - dsGhostLead()).value, left("New session").value, 0.5f)
    }

    @Test @Config(qualifiers = "w900dp-h844dp") fun newSessionBesideAnotherButtonKeepsTheGap() {
        show(row(), width = 700)
        assertEquals(top("Resume"), top("New session"))
        assertEquals((compose.onNodeWithText("Compact and resume").getUnclippedBoundsInRoot().right + DsDimens.S2).value, left("New session").value, 0.5f)
    }

    @Test fun theButtonsSayWhatTheyDo() {
        show(row())
        assertEquals(PEEK_HINT, clickLabel("Peek"))
        assertEquals("Read the conversation without resuming it", PEEK_HINT)
        assertEquals("Start a fresh conversation in this pane. The old one stays and can be resumed from the session list", clickLabel("New session"))
    }

    // ─── The peek strip ───

    private fun strip(width: Int) {
        compose.setContent {
            CrundiTheme { CompositionLocalProvider(LocalInspectionMode provides true) { Box(Modifier.width(width.dp)) { DsPeekStrip("Closed while idle · 3 hours ago", {}) } } }
        }
    }

    @Test @Config(qualifiers = "w900dp-h844dp") fun theStripSaysWhyAndThatSendingResumes() {
        strip(500)
        assertTrue(placed("Closed while idle · 3 hours ago") && placed(PEEK_STRIP_HINT))
        assertEquals("Back to the parked card", clickLabel("Hide"))
        // In the card's column: 8 in from the edge, then the strip's own 12, the dot and its gap.
        val words = compose.onNodeWithText("Closed while idle · 3 hours ago").getUnclippedBoundsInRoot()
        assertEquals((DsDimens.S2 + DsDimens.S3 + DsDimens.Dot + DsDimens.S2).value, words.left.value, 0.5f)
    }

    @Test @Config(qualifiers = "w900dp-h844dp") fun theStripIsAtMost820() {
        strip(900)
        val hide = compose.onNodeWithText("Hide").getUnclippedBoundsInRoot()
        // 820 centred in 900 - 16, its 4 at the end.
        assertEquals((8f + (884f - 820f) / 2f + 820f - 4f), hide.right.value, 0.5f)
    }

    @Test fun theStripsHintGoesFirstAndWhole() {
        strip(330)
        assertTrue(placed("Closed while idle · 3 hours ago"))
        assertFalse(placed(PEEK_STRIP_HINT))
    }

    // ─── The chat screen asleep: the card in the composer's place, Peek brings the composer ───

    private fun asleepChat() {
        val c = FakeApi.chat(0)
        val p = row().copy(id = c.id)
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalAppServices provides FakeServices.default(), LocalInspectionMode provides true) {
                    ChatScreen(ChatUi(c, pane = p, draft = "and the 401 renewal"), object : ChatActions {})
                }
            }
        }
    }

    @Test fun asleepTheCardStandsInTheComposersPlace() {
        asleepChat()
        assertTrue(shown("Peek"))
        assertFalse("no composer under the card", shown("and the 401 renewal"))
        assertFalse(shown("Sending resumes it", substring = true))
    }

    @Test fun peekingADropIsTakenAndResumesTheChat() {
        val c = FakeApi.chat(0)
        asleepChat()
        assertEquals(DropKind.Parked, PaneDrop.targets["chat:" + c.id]?.kind)
        compose.onNodeWithText("Peek").performClick()
        compose.waitForIdle()
        assertEquals(DropKind.Chat, PaneDrop.targets["chat:" + c.id]?.kind)
    }

    @Test fun peekGivesTheBoxTheFocusAndItsModel() {
        asleepChat()
        compose.onNodeWithText("Peek").performClick()
        compose.waitForIdle()
        compose.onNode(isFocused()).assertExists()
        // The asleep chat's own state has no model yet: the row's gauge names it.
        val c = FakeApi.chat(0).copy(model = "", modelId = "")
        val ui = peekComposerUi(ChatUi(c, pane = row().copy(id = c.id)))
        assertEquals("claude-opus-5-5", ui.chat.modelId)
        assertEquals("Opus 5.5", ui.chat.model)
    }

    @Test fun peekShowsTheComposerAndHideGoesBack() {
        asleepChat()
        compose.onNodeWithText("Peek").performClick()
        compose.waitForIdle()
        assertTrue(shown("Sending resumes it", substring = true))
        assertTrue("the draft is kept and shown", shown("and the 401 renewal"))
        assertFalse(shown("Resume picks up this conversation"))
        compose.onNodeWithText("Hide").performClick()
        compose.waitForIdle()
        assertTrue(shown("Resume picks up this conversation"))
        assertFalse(shown("and the 401 renewal"))
    }

    // ─── The header's words (O5) ───

    @Test fun theHeaderSaysWhyItClosedAndEchoesTheButton() {
        val idle = chatHead(AgentState.Idle, exited = false, asleep = true, waking = false, why = "Closed while idle")
        assertEquals(DsDotKind.Parked, idle.dot)
        assertEquals("Closed while idle", idle.word)
        assertEquals("Resuming…", chatHead(AgentState.Idle, exited = false, asleep = true, waking = true, wakeMode = "resume").word)
        assertEquals("Compacting…", chatHead(AgentState.Idle, exited = false, asleep = true, waking = true, wakeMode = "compact").word)
        assertEquals("Starting…", chatHead(AgentState.Idle, exited = false, asleep = true, waking = true, wakeMode = "new").word)
        for (w in listOf("Asleep", "Waking…")) assertFalse(chatHead(AgentState.Idle, exited = false, asleep = true, waking = false).word == w)
    }

    // ─── Nothing drawn while idle ───

    @Test fun nothingInItMovesOnItsOwn() {
        val root = listOf("src/main/java/mv/obitech/crundi/ui", "app/src/main/java/mv/obitech/crundi/ui").map(::File).first { it.isDirectory }
        val files = listOf("ds/DsGauge.kt", "ds/DsParked.kt", "ds/DsDialog.kt", "ds/DsButtons.kt", "workbench/ParkedPane.kt", "workbench/SessionChooser.kt", "chats/ParkedPreview.kt", "chats/ChatSleep.kt")
        for (f in files) {
            val text = File(root, f).readText().replace("\r\n", "\n")
            for (b in listOf("rememberInfiniteTransition", "infiniteRepeatable", "while (true)", "withFrameNanos", "withFrameMillis", "postDelayed", "delay(1000", "blur(")) {
                assertFalse("$f has $b: nothing moves on a still screen", text.contains(b))
            }
        }
        // The blur and the 72% veil are gone from the parked view; the transcript is at 45%.
        val pane = File(root, "workbench/ParkedPane.kt").readText()
        assertTrue(pane.contains("PARKED_TRANSCRIPT_ALPHA = 0.45f"))
        assertFalse(File(root, "workbench/Launchers.kt").readText().contains("ParkedBody"))
    }
}
