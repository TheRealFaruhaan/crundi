package mv.obitech.crundi.screens

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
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
import mv.obitech.crundi.api.AccountUsage
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.VoiceSpend
import mv.obitech.crundi.api.WorkersApi
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatPlace
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.Usage
import mv.obitech.crundi.api.model.UsagePoint
import mv.obitech.crundi.api.model.UsageWindow
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsKeyTray
import mv.obitech.crundi.ui.ds.DsPanelFrame
import mv.obitech.crundi.ui.ds.DsPanelHeader
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.UsageEvents
import mv.obitech.crundi.ui.operations.UsageSheet
import mv.obitech.crundi.ui.operations.UsageState
import mv.obitech.crundi.ui.shell.IconPick
import mv.obitech.crundi.ui.shell.ProjectIconActions
import mv.obitech.crundi.ui.shell.ProjectIconBody
import mv.obitech.crundi.ui.shell.ProjectIconDialog
import mv.obitech.crundi.ui.shell.ProjectIconModel
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.shell.iconSheetTitle
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneFrame
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneMenuBody
import mv.obitech.crundi.ui.workbench.PaneSheetRows
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.PendingCell
import mv.obitech.crundi.ui.workbench.TerminalLauncher
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WorkbenchActions
import mv.obitech.crundi.ui.workbench.WorkbenchScreen
import mv.obitech.crundi.ui.workbench.WorkbenchUi
import mv.obitech.crundi.ui.workspace.terminal.TermEmulator
import mv.obitech.crundi.ui.workspace.terminal.TerminalScreen
import mv.obitech.crundi.ui.workspace.terminal.TerminalUi
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * UAT round 1's Android fixes, drawn fresh (uat1-*): the usage sheet's named Window and Range controls, the reset
 * line "Resets in 1h 59m, Tue 08:20" with its figures in mono, the legend without colour names and the over band on
 * the over-pace ramp (F162); the empty slot with Files (F154); the launcher in sentence case (F163); Move left and
 * Move right unavailable at an edge, saying why (F164); the key tray wrapped on a phone, groups 12 apart across and
 * down (F175); the Icon… sheet's mono path (F159) and the crop step's title with the crop icon (F198).
 */
class Uat1Screens : ScreenshotTest() {
    private val services = FakeServices.default(
        FakeServices.shellData.copy(capabilities = setOf("chat-secret-preauth", "chat-aside", WorkersApi.PULL_CAPABILITY)),
    )

    // ─── F162: the usage sheet ───

    /** The phone's sheet, both lines on so the legend has both groups and the chart both bands. */
    @Test fun usageSheet() = shoot("uat1-usage-sheet") { UsageSheet(usageState(), UsageEvents(), onDismiss = {}) }

    /** Without a spending limit. */
    @Test @Config(qualifiers = "+w412dp-h1700dp") fun usageSheetNoLimit() = shoot("uat1-usage-sheet-no-limit") {
        val u = usageState()
        UsageSheet(u.copy(api = u.api!!.copy(monthlyLimitUsd = 100_000.0, deepgramLimitUsd = 100_000.0, spend = VoiceSpend(claudeUsd = 3.5, deepgramUsd = 1.04, turns = 142))), UsageEvents(), onDismiss = {})
    }

    @Test @Config(qualifiers = "+w412dp-h1700dp") fun usageSheetFull() = shoot("uat1-usage-sheet-full") { UsageSheet(usageState(), UsageEvents(), onDismiss = {}) }

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun usageSheetTablet() = shoot("uat1-usage-sheet-tablet") { UsageSheet(usageState(), UsageEvents(), onDismiss = {}, phone = false) }

    // ─── F154, F163: the empty slot and the launcher ───

    private val chat = PaneView(
        "t:c1", PaneKind.Chat, "Phase 2: Android shell", AgentState.Working,
        pane = Pane("c1", "crundi", "Phase 2: Android shell", titleBy = "person", agentState = "working", status = "running"),
    )
    private val files = PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files))
    private val pending = PaneView.ofPending(PendingCell("n1"))

    @Composable
    private fun Body(v: PaneView) {
        Text(
            if (v.kind == PaneKind.Chat) "The strip, the sheets and the header are in." else "src/  docs/  android/  package.json  README.md",
            style = DsType.Body.copy(color = DsColors.T2), modifier = Modifier.padding(14.dp),
        )
    }

    /** A project's workbench with one empty slot: every kind is offered, Files second, as the web's. */
    @Test fun emptySlot() = shoot("uat1-empty-slot", services) {
        WorkbenchScreen(WorkbenchUi("crundi", Mosaic.leaf(null), emptyMap()), WorkbenchActions.None) { Body(it) }
    }

    /** A chat beside an empty slot: all but the chat's own kind, Files among them. */
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun emptySlotTablet() = shoot("uat1-empty-slot-tablet", services) {
        WorkbenchScreen(
            WorkbenchUi("crundi", Mosaic.split(Mosaic.Dir.Row, listOf(Mosaic.leaf(chat.key), Mosaic.leaf(null))), mapOf(chat.key to chat), focused = chat.key),
            WorkbenchActions.None,
        ) { Body(it) }
    }

    /** "Empty shell", "UI mode", "Terminal". */
    @Test fun launcher() = shoot("uat1-launcher", services) {
        PaneFrame(pending, PaneActions.None, Modifier.fillMaxSize(), focused = true) {
            TerminalLauncher({}, places = listOf(ChatPlace("pc1", "Studio PC", "worker:pc1")))
        }
    }

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun launcherTablet() = shoot("uat1-launcher-tablet", services) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(8.dp)) {
            PaneFrame(pending, PaneActions.None, Modifier.fillMaxSize()) { TerminalLauncher({}) }
        }
    }

    // ─── F164: Move at an edge ───

    /** The only pane: neither move is possible. */
    private val alone = object : PaneActions { override fun canMove(v: PaneView, by: Int) = false }
    /** The first column of several: only Move right. */
    private val leftEdge = object : PaneActions { override fun canMove(v: PaneView, by: Int) = by > 0 }

    /** The first column's "…" menu: Move left unavailable, "Nothing to its left". */
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun panelMenuEdgeTablet() = shoot("uat1-panel-menu-edge-tablet", services) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp)) {
            PaneFrame(files, PaneActions.None, Modifier.fillMaxSize(), focused = true) { Body(files) }
            Box(Modifier.align(Alignment.TopStart).offset(x = 560.dp, y = 44.dp)) { PaneMenuBody(files, leftEdge, width = 1000.dp) }
        }
    }

    /** The only pane's "…" menu: both moves unavailable, each saying why. */
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun panelMenuAloneTablet() = shoot("uat1-panel-menu-alone-tablet", services) {
        Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp)) {
            PaneFrame(files, PaneActions.None, Modifier.fillMaxSize(), focused = true) { Body(files) }
            Box(Modifier.align(Alignment.TopStart).offset(x = 560.dp, y = 44.dp)) { PaneMenuBody(files, alone, width = 1000.dp) }
        }
    }

    /** The phone's sheet of the only pane: Move left and Move right in --t3, with their reasons. */
    @Test fun panelSheetEdge() = shoot("uat1-panel-sheet-edge", services) {
        Box(Modifier.fillMaxSize()) {
            WorkbenchScreen(WorkbenchUi("crundi", Mosaic.leaf(files.key), mapOf(files.key to files)), WorkbenchActions.None) { Body(it) }
            Box(Modifier.fillMaxSize().background(DsColors.Scrim))
            DsTheme {
                DsSheetSurface(Modifier.align(Alignment.BottomCenter).fillMaxWidth(), title = files.title) { PaneSheetRows(files, alone) }
            }
        }
    }

    // ─── F175: the key tray wrapped on a phone ───

    @Test fun keyTrayWrapped() {
        val e = TermEmulator(50, 36)
        e.write("crundi@dev:~/projects/atlas$ npm test\r\n\r\n2 passed\r\ncrundi@dev:~/projects/atlas$ ")
        shoot("uat1-key-tray-wrapped") {
            Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                DsPanelFrame(Modifier.fillMaxSize(), focused = true, phone = true) {
                    Column(Modifier.fillMaxSize()) {
                        DsTheme {
                            DsPanelHeader(
                                "terminal", "Shell", kind = "Terminal", state = DsPanelState(DsDotKind.Ok, say = "Running"),
                                onMore = {}, onPin = {}, pinned = false, onFull = {}, full = false, onClose = {}, phone = true,
                            )
                        }
                        Box(Modifier.fillMaxWidth().weight(1f)) {
                            TerminalScreen(TerminalUi("Shell", tools = true), e, e.version, inPane = true, onAttach = {})
                        }
                    }
                }
            }
        }
    }

    /** The narrowest phone (320): the Ctrl group and the keys group each wrap within, 6 apart, groups 12 apart. */
    @Test @Config(qualifiers = "w320dp-h640dp") fun keyTrayNarrow() = shoot("uat1-key-tray-narrow") {
        DsTheme {
            Column(Modifier.fillMaxSize().background(DsColors.Bg0), verticalArrangement = Arrangement.Bottom) { DsKeyTray({}) }
        }
    }

    // ─── F159, F198: the Icon… sheet ───

    private val atlasFound = ProjectSummary(
        "atlas", "Atlas", "/home/crundi/projects/atlas",
        icon = "/api/project-icon?project=atlas&v=lx3k2a-1f4", iconSource = "found", iconFoundAt = "assets/icon.png",
    )

    private fun iconSheet(name: String, cropping: Boolean, tablet: Boolean = false) = shoot(name) {
        val picture = remember { picture(128) }
        val model = remember { ProjectIconModel(pick = if (cropping) IconPick(ByteArray(0), "image/png", cropBitmap(480, 320)) else null) }
        DsTheme {
            Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                Box(Modifier.fillMaxSize().background(DsColors.Scrim))
                val body: @Composable () -> Unit = { ProjectIconBody(atlasFound, true, model, picture, ProjectIconActions(), phone = !tablet) }
                if (tablet) Box(Modifier.fillMaxSize().padding(DsDimens.S4), contentAlignment = Alignment.Center) { ProjectIconDialog(iconSheetTitle(atlasFound)) { body() } }
                else DsSheetSurface(Modifier.align(Alignment.BottomCenter), title = iconSheetTitle(atlasFound)) { body() }
            }
        }
    }

    /** "Found in" in the sans face, "assets/icon.png" in mono. */
    @Test fun iconSheetFound() = iconSheet("uat1-icon-sheet-found", cropping = false)

    /** The crop step: the crop icon and "Crop to a square" over the crop. */
    @Test fun iconCrop() = iconSheet("uat1-icon-crop", cropping = true)

    @Test @Config(qualifiers = "+w1000dp-h800dp") fun iconCropTablet() = iconSheet("uat1-icon-crop-tablet", cropping = true, tablet = true)

    private fun picture(side: Int): ImageBitmap {
        val b = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = 0xFF4F46E5.toInt()
        c.drawRoundRect(0f, 0f, side.toFloat(), side.toFloat(), side / 5f, side / 5f, p)
        p.color = 0xFFFBBF24.toInt()
        c.drawCircle(side / 2f, side / 2f, side / 4f, p)
        return b.asImageBitmap()
    }

    private fun cropBitmap(w: Int, h: Int): Bitmap {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        c.drawColor(0xFF1E3A5F.toInt())
        p.color = 0xFF2F5D8A.toInt()
        var x = 0
        while (x < w) { c.drawRect(x.toFloat(), 0f, (x + w / 16).toFloat(), h.toFloat(), p); x += w / 8 }
        p.color = 0xFFFBBF24.toInt()
        c.drawCircle(w / 2f, h / 2f, minOf(w, h) / 4f, p)
        return b
    }

    /**
     * The usage sample of the shell2 meters pictures: the five hours under pace, the week ahead of it early on and
     * under it now (both bands), Opus and Sonnet, the voice spend with no Admin key; both lines on.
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
            weekOpus = UsageWindow(48, iso(weekReset)),
            weekSonnet = UsageWindow(12, iso(weekReset)),
            fetchedAt = iso(now - 3 * 60_000L - 30_000L),
            subscriptionType = "max",
        )
        val weekStart = weekReset - 7 * 24 * hour
        val history = generateSequence(weekStart + hour) { it + 3 * hour }.takeWhile { it <= now }.map { at ->
            val gone = (at - weekStart).toDouble() / (now - weekStart)
            val weekOpt = ((at - weekStart).toDouble() / (7 * 24 * hour) * 100).toInt()
            var reset = fiveReset
            while (reset - 5 * hour > at) reset -= 5 * hour
            val fiveOpt = ((at - (reset - 5 * hour)).toDouble() / (5 * hour) * 100).toInt()
            UsagePoint(
                at = at, week = (61 * kotlin.math.sqrt(gone)).toInt(), weekOpt = weekOpt, weekReset = iso(weekReset),
                five = (fiveOpt * 0.7 + 8).toInt(), fiveOpt = fiveOpt, fiveReset = iso(reset),
            )
        }.toList()
        val voice = VoiceSettings(
            nextReset = "2027-01-01", deepgramNextReset = "2027-01-01",
            spend = VoiceSpend(claudeUsd = 0.0, deepgramUsd = 0.0, turns = 0),
        )
        return UsageState(Load.Ready(usage), Load.Ready(history), showFive = true, now = now, api = voice, account = AccountUsage(needsKey = true))
    }
}
