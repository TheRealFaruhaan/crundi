package mv.obitech.crundi.screens

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.dp
import java.time.Instant
import kotlin.math.sqrt
import mv.obitech.crundi.api.AccountUsage
import mv.obitech.crundi.api.WorkersApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatPc
import mv.obitech.crundi.api.model.ChatPlace
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.Usage
import mv.obitech.crundi.api.model.UsagePoint
import mv.obitech.crundi.api.model.UsageWindow
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatSheet
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.ds.DsJumpGroup
import mv.obitech.crundi.ui.ds.DsJumpItem
import mv.obitech.crundi.ui.ds.DsJumpList
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.UsageEvents
import mv.obitech.crundi.ui.operations.UsageSheet
import mv.obitech.crundi.ui.operations.UsageState
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.IconPick
import mv.obitech.crundi.ui.shell.ProjectIconActions
import mv.obitech.crundi.ui.shell.ProjectIconBody
import mv.obitech.crundi.ui.shell.ProjectIconDialog
import mv.obitech.crundi.ui.shell.ProjectIconModel
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.shell.iconSheetTitle
import mv.obitech.crundi.ui.shell.jumpGroups
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneFrame
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneSheetRows
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.PendingCell
import mv.obitech.crundi.ui.workbench.TerminalLauncher
import mv.obitech.crundi.ui.workbench.WorkbenchActions
import mv.obitech.crundi.ui.workbench.WorkbenchScreen
import mv.obitech.crundi.ui.workbench.WorkbenchUi
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * UAT round 2's Android fixes, pictured (uat2-*): the Icon… sheet's Done at its foot and the crop's Save and Cancel
 * centred under the stage, the path in --t2 (F281, F286); the launcher's Claude card (F282); the usage chart's
 * ticks on local midnights, the stale sentence's plain clause and the empty chart's words (F283, F284); the jump
 * list's 16 icon box (F288); "Ask on the side" as one row everywhere and its sheet's title (F280).
 */
class Uat2Screens : ScreenshotTest() {
    private val services = FakeServices.default(
        FakeServices.shellData.copy(capabilities = setOf("chat-secret-preauth", "chat-aside", WorkersApi.PULL_CAPABILITY)),
    )

    // ─── F281, F286: the Icon… sheet ───

    private val found = ProjectSummary(
        "found-icon", "found-icon", "/home/crundi/projects/found-icon",
        icon = "/api/project-icon?project=found-icon&v=lx3k2a-1f4", iconSource = "found", iconFoundAt = "assets/icon.png",
    )

    private fun iconSheet(name: String, cropping: Boolean, tablet: Boolean = false) = shoot(name) {
        val picture = remember { picture(128) }
        val model = remember { ProjectIconModel(pick = if (cropping) IconPick(ByteArray(0), "image/png", cropBitmap(480, 320)) else null) }
        DsTheme {
            Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                Box(Modifier.fillMaxSize().background(DsColors.Scrim))
                val body: @Composable () -> Unit = { ProjectIconBody(found, true, model, picture, ProjectIconActions(), phone = !tablet) }
                if (tablet) Box(Modifier.fillMaxSize().padding(DsDimens.S4), contentAlignment = Alignment.Center) { ProjectIconDialog(iconSheetTitle(found)) { body() } }
                else DsSheetSurface(Modifier.align(Alignment.BottomCenter), title = iconSheetTitle(found)) { body() }
            }
        }
    }

    /** The phone's sheet: the picture, "Found in assets/icon.png" all in --t2, Upload an image, and Done at the foot. */
    @Test fun iconSheetDone() = iconSheet("uat2-icon-sheet-done", cropping = false)

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun iconSheetDoneTablet() = iconSheet("uat2-icon-sheet-done-tablet", cropping = false, tablet = true)

    /** The crop: Save and Cancel centred under the stage. */
    @Test fun iconCrop() = iconSheet("uat2-icon-crop", cropping = true)

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun iconCropTablet() = iconSheet("uat2-icon-crop-tablet", cropping = true, tablet = true)

    // ─── F282: the launcher ───

    private val pending = PaneView.ofPending(PendingCell("n1"))

    @Test fun launcher() = shoot("uat2-launcher", services) {
        PaneFrame(pending, PaneActions.None, Modifier.fillMaxSize(), focused = true) { TerminalLauncher({}) }
    }

    @Test fun launcherRunsOn() = shoot("uat2-launcher-runs-on", services) {
        PaneFrame(pending, PaneActions.None, Modifier.fillMaxSize(), focused = true) {
            TerminalLauncher({}, places = listOf(ChatPlace("pc1", "Studio PC", "worker:pc1")))
        }
    }

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun launcherTablet() = shoot("uat2-launcher-tablet", services) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(8.dp)) {
            PaneFrame(pending, PaneActions.None, Modifier.fillMaxSize()) { TerminalLauncher({}) }
        }
    }

    // ─── F283, F284: the usage sheet ───

    /** The week stale, not signed in: the sentence ends in one plain clause; the chart's ticks on midnights. */
    @Test @Config(qualifiers = "+w390dp-h1500dp") fun usageSheet() = shoot("uat2-usage-sheet") { UsageSheet(usageState(), UsageEvents(), onDismiss = {}) }

    @Test @Config(qualifiers = "+w1000dp-h1000dp") fun usageSheetTablet() = shoot("uat2-usage-sheet-tablet") { UsageSheet(usageState(), UsageEvents(), onDismiss = {}, phone = false) }

    /** The Month range on a phone: midnights, as far apart as the labels need. */
    @Test @Config(qualifiers = "+w390dp-h1500dp") fun usageSheetMonth() = shoot("uat2-usage-sheet-month") {
        UsageSheet(usageState().copy(range = "month"), UsageEvents(), onDismiss = {})
    }

    /** No samples in the range: the chart's two plain sentences. */
    @Test @Config(qualifiers = "+w390dp-h1500dp") fun usageSheetEmpty() = shoot("uat2-usage-sheet-empty") {
        UsageSheet(usageState().copy(history = Load.Ready(emptyList())), UsageEvents(), onDismiss = {})
    }

    // ─── F288: the jump list ───

    private fun jumpWithProjects(): List<DsJumpGroup> {
        val panels = DsJumpGroup("Panels", listOf(
            DsJumpItem("t:c1", "message-square", "Android API", "Chat"),
            DsJumpItem("t:s1", "terminal", "Shell", "Terminal"),
            DsJumpItem("w:f", "folder", "Files", "Panel"),
        ))
        return listOf(panels) + jumpGroups(emptyList(), emptyList(), emptyList(), FakeServices.shellData.projects, "crundi", emptyList())
    }

    /** Panels' 13 icons and the projects' 16 pictures: every title starts on one line. */
    @Test fun jumpProjects() = shoot("uat2-jump-projects") { DsTheme { DsJumpList(jumpWithProjects(), onGo = {}, onDismiss = {}) } }

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun jumpProjectsTablet() = shoot("uat2-jump-projects-tablet") {
        DsTheme { DsJumpList(jumpWithProjects(), onGo = {}, onDismiss = {}) }
    }

    // ─── F280: Ask on the side ───

    private val chat = PaneView(
        "t:c1", PaneKind.Chat, "Phase 2: Android shell", AgentState.Working,
        pane = Pane("c1", "crundi", "Phase 2: Android shell", titleBy = "person", agentState = "working", status = "running"),
    )

    /** A chat's sheet on the phone: "Ask on the side", one line, no subtitle. */
    @Test fun panelSheet() = shoot("uat2-panel-sheet", services) {
        Box(Modifier.fillMaxSize()) {
            WorkbenchScreen(WorkbenchUi("crundi", Mosaic.leaf(chat.key), mapOf(chat.key to chat), focused = chat.key), WorkbenchActions.None) {
                Text("The strip, the sheets and the header are in.", style = CrundiType.Body.copy(color = CrundiColors.TextSecondary), modifier = Modifier.padding(14.dp))
            }
            Box(Modifier.fillMaxSize().background(DsColors.Scrim))
            DsTheme {
                DsSheetSurface(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), title = chat.title) { PaneSheetRows(chat, PaneActions.None, pinned = true) }
            }
        }
    }

    private val noChat = object : ChatActions {}
    private val bubbleHost = object : Host { override val isBubble = true }

    private fun bubbleChat(): ChatUi {
        val studio = ChatPc(where = "worker:w1", name = "Studio PC", online = true, branch = "pc/studio-pc/d11dcb57")
        val row = FakeApi.state.chats("crundi").first().copy(where = "worker:w1", pc = studio, titleBy = "person")
        return ChatUi(FakeApi.chat(0).copy(state = AgentState.Working), pane = row, isBubble = true, secretsOk = true, secretGrants = 2, asideOk = true, titleMine = true, titleOffer = true)
    }

    /** The bubble's sheet: "Ask on the side" with no detail line. */
    @Test fun bubbleMenu() = shoot("uat2-bubble-menu", host = bubbleHost) { ChatScreen(bubbleChat().copy(sheet = ChatSheet.Menu), noChat) }

    /** The sheet it opens: titled "Ask on the side", its explanation in --t2. */
    @Test fun askAside() = shoot("uat2-ask-aside", host = bubbleHost) { ChatScreen(bubbleChat().copy(sheet = ChatSheet.Aside()), noChat) }
    /** Ask on the side, asked: the question, the wait, the answer, and why there is none (F296). */
    @Test fun askAsideAsking() = shoot("uat2-ask-aside-asking", host = bubbleHost) {
        ChatScreen(bubbleChat().copy(sheet = ChatSheet.Aside(question = "Which files did it change so far?", asked = true)), noChat)
    }
    @Test fun askAsideAnswered() = shoot("uat2-ask-aside-answered", host = bubbleHost) {
        ChatScreen(bubbleChat().copy(sheet = ChatSheet.Aside(question = "Which files did it change so far?", asked = true, answer = "It changed **src/webapp.js** and **docs/api.md**, and added a test in scripts/test-api.mjs.")), noChat)
    }
    @Test fun askAsideFailed() = shoot("uat2-ask-aside-failed", host = bubbleHost) {
        ChatScreen(bubbleChat().copy(sheet = ChatSheet.Aside(question = "Which files did it change so far?", asked = true, error = "This chat has no conversation to answer from yet.")), noChat)
    }
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun askAsideTablet() = shoot("uat2-ask-aside-tablet", host = bubbleHost) {
        ChatScreen(bubbleChat().copy(sheet = ChatSheet.Aside(question = "Which files did it change so far?", asked = true, answer = "It changed src/webapp.js and docs/api.md.")), noChat)
    }

    // ─── Samples ───

    private fun picture(side: Int): ImageBitmap {
        val b = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = 0xFF3B82D6.toInt()
        c.drawRoundRect(0f, 0f, side.toFloat(), side.toFloat(), side / 5f, side / 5f, p)
        return b.asImageBitmap()
    }

    private fun cropBitmap(w: Int, h: Int): Bitmap {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        c.drawColor(0xFF2FA89A.toInt())
        p.color = 0xFFFFC940.toInt()
        c.drawCircle(w / 2f, h / 2f, minOf(w, h) / 4f, p)
        return b
    }

    /**
     * The shell2 meters sample, the week's refresh failed for want of a sign-in: every 3 hours through the past 30
     * days, so the Week and Month ranges both have their lines.
     */
    private fun usageState(): UsageState {
        val now = FixedClock.NOW
        val hour = 3_600_000L
        fun iso(ms: Long) = Instant.ofEpochMilli(ms).toString()
        val weekReset = now + 2 * 86_400_000L + 2 * hour + 30 * 60_000L
        val fiveReset = now + hour + 59 * 60_000L + 30_000L
        val usage = Usage(
            fiveHour = UsageWindow(39, iso(fiveReset)),
            week = UsageWindow(61, iso(weekReset)),
            fetchedAt = iso(now - 3 * 60_000L - 30_000L),
            ok = false,
            error = "Not signed in to Claude (no OAuth token found)",
        )
        val week = 7 * 24 * hour
        val history = generateSequence(now - 30 * 24 * hour) { it + 3 * hour }.takeWhile { it <= now }.map { at ->
            var reset = weekReset
            while (reset - week > at) reset -= week
            val weekStart = reset - week
            val weekOpt = ((at - weekStart).toDouble() / week * 100).toInt()
            val gone = (at - weekStart).toDouble() / week
            var five = fiveReset
            while (five - 5 * hour > at) five -= 5 * hour
            val fiveOpt = ((at - (five - 5 * hour)).toDouble() / (5 * hour) * 100).toInt()
            UsagePoint(
                at = at, week = (100 * sqrt(gone) * 0.85).toInt(), weekOpt = weekOpt, weekReset = iso(reset),
                five = (fiveOpt * 0.7 + 8).toInt(), fiveOpt = fiveOpt, fiveReset = iso(five),
            )
        }.toList()
        return UsageState(Load.Ready(usage), Load.Ready(history), showFive = true, now = now, account = AccountUsage(needsKey = true))
    }
}
