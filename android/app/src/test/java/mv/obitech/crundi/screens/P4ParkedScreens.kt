package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ParkedGauge
import mv.obitech.crundi.api.model.ResumableSession
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.chats.ChatSleep
import mv.obitech.crundi.ui.chats.ParkedChatCopy
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.workbench.GhostLines
import mv.obitech.crundi.ui.workbench.LaunchMode
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneFrame
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.ParkedBody
import mv.obitech.crundi.ui.workbench.SessionChooser
import mv.obitech.crundi.ui.workbench.SessionChooserCard
import mv.obitech.crundi.ui.workbench.SessionChooserDialog
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Rule
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Phase 4's screens on Android (build spec 4, 6.2), at a phone's 390 unless named "-tablet" (641): the parked
 * pane (a long chat, a short one, an unknown model, a Claude terminal, a shell, the folds of a short pane, busy
 * and failed), Peek, the chat screen and the bubble asleep, and the resume chooser with its long step.
 */
@Config(qualifiers = "+w390dp-h844dp")
open class P4ParkedScreens : ScreenshotTest() {
    /** "-tablet" in the twin at 641 ([P4ParkedScreensTablet]). */
    protected open val at = ""
    private val now = FixedClock.NOW
    private val h = 3_600_000L
    private val noChat = object : ChatActions {}
    private val bubbleHost = object : Host { override val isBubble = true }
    private val messages get() = FakeApi.chat(0).visible

    private fun row(
        paneKind: String = "ui", reason: String = "idle", ago: Long = 3 * h, has: Boolean = true, tokens: Long = 48_200,
        long: Boolean = false, gauge: ParkedGauge? = ParkedGauge(tokens, "claude-opus-5-5", "Opus 5.5", 1_000_000, 367_000), shell: Boolean = false,
        title: String = "Retry the uploads",
    ) = Pane(
        "p1", "crundi", title = title, kind = "parked", status = "parked", paneKind = paneKind, reason = reason, parkedAt = now - ago,
        hasSession = has, tokens = tokens, heavy = tokens > 100_000, gauge = gauge, shellOnly = shell,
        long = buildJsonObject { put("tokens", long); put("age", false) },
    )

    private val longChat = row(tokens = 123_900, long = true, ago = 26 * h, reason = "manual")
    private val shortChat = row()

    /** In a pane's frame, as the workbench draws it (header: the hollow dot, why it closed). */
    @Composable
    private fun InPane(p: Pane, modifier: Modifier = Modifier.fillMaxSize(), busy: String? = null, error: String? = null, chat: Boolean = true) {
        val v = PaneView.ofPane(p)
        PaneFrame(v, PaneActions.None, modifier) {
            ParkedBody(p, {}, busy = busy, error = error, now = now) { if (chat && p.hasSession) ParkedChatCopy(messages) else GhostLines() }
        }
    }

    @Test fun parkedLong() = shoot("p4-parked-long$at") { InPane(longChat) }
    @Test fun parkedShort() = shoot("p4-parked-short$at") { InPane(shortChat) }
    @Test fun parkedUnknownModel() = shoot("p4-parked-unknown$at") {
        InPane(row(tokens = 213_000, long = true, gauge = ParkedGauge(213_000, "claude-mystery-9", "", 0, 0), reason = "restart", ago = 9 * 24 * h))
    }
    @Test fun parkedTerminal() = shoot("p4-parked-terminal$at") {
        InPane(row(paneKind = "terminal", tokens = 230_000, long = true, title = "Terminal"), chat = false)
    }
    @Test fun parkedShell() = shoot("p4-parked-shell$at") {
        InPane(row(paneKind = "terminal", has = false, shell = true, gauge = null, tokens = 0, title = "Shell", reason = "restart", ago = 5 * 60_000), chat = false)
    }

    /**
     * Three panes on a tall phone (D11, by the body's height under the 48 header): 470 high (all of it), 330
     * (a body under 330: one-line note, no "what"), 250 (a body under 210: no head on the gauge, no note, one row).
     */
    @Test @Config(qualifiers = "+w390dp-h1060dp") open fun parkedFolds() = folds()

    protected fun folds() = shoot("p4-parked-short-pane$at") {
        Column(Modifier.fillMaxSize()) {
            InPane(longChat, Modifier.fillMaxWidth().height(470.dp))
            InPane(longChat, Modifier.fillMaxWidth().height(330.dp))
            InPane(longChat, Modifier.fillMaxWidth().height(250.dp))
        }
    }

    @Test fun parkedBusy() = shoot("p4-parked-busy$at") {
        Column(Modifier.fillMaxSize()) {
            InPane(longChat, Modifier.fillMaxWidth().height(420.dp), busy = "compact")
            InPane(shortChat, Modifier.fillMaxWidth().height(420.dp), error = "Could not resume it: project \"crundi\" no longer exists.")
        }
    }


    // ─── The chat screen and the bubble ───

    private fun asleep(p: Pane = longChat) = ChatUi(FakeApi.chat(0), pane = p.copy(id = FakeApi.chat(0).id), draft = "and the 401 renewal")

    @Test fun chatAsleep() = shoot("p4-chat-asleep$at") { ChatScreen(asleep(), noChat) }
    @Test fun bubbleAsleep() = shoot("p4-bubble-asleep$at", host = bubbleHost) { ChatScreen(asleep(shortChat).copy(isBubble = true), noChat) }
    @Test fun bubbleResuming() = shoot("p4-bubble-asleep-resuming$at", host = bubbleHost) { ChatScreen(asleep(shortChat).copy(isBubble = true, waking = "resume"), noChat) }
    @Test fun bubbleWakeFailed() = shoot("p4-bubble-asleep-failed$at", host = bubbleHost) {
        ChatScreen(asleep(shortChat).copy(isBubble = true, error = ChatSleep.WAKE_FAILED + "project \"crundi\" no longer exists."), noChat)
    }

    // ─── The resume chooser ───

    private val sessions = listOf(
        ResumableSession("1a2b3c4d-5e6f", "Retry the uploads with backoff", updatedAt = "2026-12-12T08:15:00.000Z", sizeBytes = 912_000, tokens = 123_900, model = "claude-opus-5-5", modelName = "Opus 5.5", window = 1_000_000, compactAt = 367_000, long = JsonPrimitive(true)),
        ResumableSession("9f8e7d6c-5b4a", "March billing for Aisha", updatedAt = "2026-12-12T05:00:00.000Z", sizeBytes = 61_440, tokens = 38_000, inUse = true, model = "claude-sonnet-5-5", modelName = "Sonnet 5.5", window = 1_000_000, compactAt = 967_000),
        ResumableSession("21bae404-5e4f", "Quarterly tax report, with the regional breakdown and the notes for the auditors", updatedAt = "2026-12-10T09:00:00.000Z", sizeBytes = 180_000, tokens = 180_000, model = "claude-haiku-4-5-20251001", modelName = "Haiku 4.5", window = 200_000, compactAt = 167_000),
        ResumableSession("e301a9d9-5e4f", "Tidy the release notes", updatedAt = "2026-11-02T09:00:00.000Z", sizeBytes = 20_480),
        ResumableSession("77c0ffee-1a2b", "Port the sync job to the new queue", updatedAt = "2026-12-16T09:00:00.000Z", tokens = 152_000, model = "claude-mystery-9"),
    )

    /** The phone's bottom sheet; at 641 the dialog's panel in the middle (a dialog's own window is not in the picture). */
    @Composable
    private fun Chooser(c: SessionChooser) {
        if (at.isEmpty()) SessionChooserDialog(c, {}, {}, { _, _ -> }, {}, {})
        else Box(Modifier.fillMaxSize().padding(16.dp), contentAlignment = Alignment.Center) { SessionChooserCard(c, now = now) }
    }

    @Test fun chooser() = shoot("p4-chooser$at") { Chooser(SessionChooser("p:n1", LaunchMode.Chat, sessions)) }
    @Test fun chooserLong() = shoot("p4-chooser-long$at") { Chooser(SessionChooser("p:n1", LaunchMode.Chat, sessions, heavy = sessions.first().copy(inUse = true))) }
    @Test fun chooserFailed() = shoot("p4-chooser-failed$at") {
        Chooser(SessionChooser("p:n1", LaunchMode.TerminalSkip, emptyList(), failed = "Server error 500: disk unreadable"))
    }
    @Test fun chooserLoading() = shoot("p4-chooser-loading$at") { Chooser(SessionChooser("p:n1", LaunchMode.Chat, emptyList(), loading = true)) }
}

/** The same pictures at a tablet's 641 ("-tablet"). */
@Config(qualifiers = "+w641dp-h900dp")
class P4ParkedScreensTablet : P4ParkedScreens() {
    override val at = "-tablet"
    @Test @Config(qualifiers = "+w641dp-h1060dp") override fun parkedFolds() = folds()
}

/** Peek on the chat screen (a press first, so a test rule of its own): the conversation at full, the strip, and the composer whose send wakes it. */
@Config(qualifiers = "+w390dp-h844dp")
open class P4ParkedPeekScreen : ScreenshotTest() {
    @get:Rule val compose = createComposeRule()
    protected open val at = ""

    @Test fun parkedPeek() {
        val c = FakeApi.chat(0)
        val p = Pane(c.id, "crundi", title = "Retry the uploads", kind = "parked", status = "parked", paneKind = "ui", reason = "idle", parkedAt = FixedClock.NOW - 26 * 3_600_000L, hasSession = true, tokens = 123_900, heavy = true, gauge = ParkedGauge(123_900, "claude-opus-5-5", "Opus 5.5", 1_000_000, 367_000))
        compose.setContent { Frame(FakeServices.default(), Host.None) { ChatScreen(ChatUi(c, pane = p, draft = "and the 401 renewal"), object : ChatActions {}) } }
        compose.onNodeWithText("Peek").performClick()
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("build/outputs/screens/p4-parked-peek$at.png")
    }
}

/** Peek at a tablet's 641. */
@Config(qualifiers = "+w641dp-h900dp")
class P4ParkedPeekScreenTablet : P4ParkedPeekScreen() {
    override val at = "-tablet"
}
