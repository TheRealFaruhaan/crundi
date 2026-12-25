package mv.obitech.crundi.screens

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.Interaction
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.FlowRowScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import mv.obitech.crundi.ui.ds.DsBottomNav
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsChip
import mv.obitech.crundi.ui.ds.DsChipData
import mv.obitech.crundi.ui.ds.DsConnState
import mv.obitech.crundi.ui.ds.DsConnection
import mv.obitech.crundi.ui.ds.DsCropState
import mv.obitech.crundi.ui.ds.DsCropView
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsHoldRing
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsJumpGroup
import mv.obitech.crundi.ui.ds.DsJumpItem
import mv.obitech.crundi.ui.ds.DsJumpList
import mv.obitech.crundi.ui.ds.DsKey
import mv.obitech.crundi.ui.ds.DsKeyTray
import mv.obitech.crundi.ui.ds.DsMeterData
import mv.obitech.crundi.ui.ds.DsMeterKind
import mv.obitech.crundi.ui.ds.DsMeterTrack
import mv.obitech.crundi.ui.ds.DsMeters
import mv.obitech.crundi.ui.ds.DsNavItem
import mv.obitech.crundi.ui.ds.DsPacingMeter
import mv.obitech.crundi.ui.ds.DsPanelFrame
import mv.obitech.crundi.ui.ds.DsPanelHeader
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.ds.DsPicSize
import mv.obitech.crundi.ui.ds.DsPlanPill
import mv.obitech.crundi.ui.ds.DsPlanStatus
import mv.obitech.crundi.ui.ds.DsProjectPicture
import mv.obitech.crundi.ui.ds.DsRail
import mv.obitech.crundi.ui.ds.DsRailAdd
import mv.obitech.crundi.ui.ds.DsRailFootButton
import mv.obitech.crundi.ui.ds.DsRailItem
import mv.obitech.crundi.ui.ds.DsReconnect
import mv.obitech.crundi.ui.ds.DsReconnectLine
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.DsStrip
import mv.obitech.crundi.ui.ds.DsTrayKey
import mv.obitech.crundi.ui.ds.Pacing
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Assert.assertTrue
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Phase 2's shell components, as the ds-* pictures of phase 1 show theirs:
 * each in its states with its name under it. Pixel 7 width (412), the phone;
 * the panel header's folds on a wider page (900), where the widths exist.
 * The numbers are the build spec's 2.4; the meters' cases are the shared
 * fixture's (usage-pace.json).
 */
@OptIn(ExperimentalLayoutApi::class)
class DsShellScreens : ScreenshotTest() {

    private val now = FixedClock.NOW
    private fun pace(used: Double, gone: Double, window: Long) = Pacing.pace(used, now + ((100 - gone) / 100 * window).toLong(), window, now)
    private fun week(used: Double, gone: Double) = DsMeterData(DsMeterKind.Week, pace(used, gone, Pacing.WEEK_MS))
    private fun five(used: Double, gone: Double) = DsMeterData(DsMeterKind.FiveHours, pace(used, gone, Pacing.FIVE_HOURS_MS))
    private fun left(d: DsMeterData) = Pacing.remaining(d.pace.resetsAt, now)

    @Test
    @Config(qualifiers = "+w900dp-h1400dp")
    fun meters() = shootDs("ds-shell-meters", "Usage meters", "DsMeters, DsPacingMeter: 5 hours (5 segments, 80) and Week (7, 112)") {
        val w = week(70.0, 51.0)
        val f = five(3.0, 16.0)
        Group("Desktop: the two as one target, and the top bar's folds") {
            Wide("the mockup: 13 under, 19 ahead") { DsMeters(f, w, {}, weekRemaining = left(w)) }
            Wide("under 900: no word, no reset") { DsMeters(f, w, {}, word = false, reset = false) }
            Wide("under 740: short labels") { DsMeters(f, w, {}, short = true, word = false, reset = false) }
            Wide("stale: last known") { DsMeters(f, w, {}, weekRemaining = left(w), stale = true) }
            Cell("pressed") { DsMeters(f, w, {}, word = false, reset = false, interactionSource = held(Press)) }
            Cell("never had a sample") { DsMeters(null, null, {}) }
            Cell("open (its history showing)") { DsMeters(f, w, {}, word = false, reset = false, open = true) }
            Cell("the 5 hours sample missing") { DsMeters(null, w, {}, weekRemaining = left(w)) }
        }
        Group("Phone: stacked, 44 high, 72 wide tracks") {
            Cell("the mockup") { DsMeters(f, w, {}, compact = true) }
            Cell("5h ahead") { DsMeters(five(70.0, 40.0), week(30.0, 60.0), {}, compact = true) }
            Cell("stale") { DsMeters(f, w, {}, compact = true, stale = true) }
            Cell("no sample") { DsMeters(null, null, {}, compact = true) }
            Cell("pressed") { DsMeters(f, w, {}, compact = true, interactionSource = held(Press)) }
            Cell("5h missing") { DsMeters(null, w, {}, compact = true) }
        }
    }

    @Test
    @Config(qualifiers = "+w900dp-h1400dp")
    fun meterCases() = shootDs("ds-shell-meter-cases", "Usage meter: cases", "DsPacingMeter on the shared fixture's cases (usage-pace.json); the track at twice the size") {
        val w = week(70.0, 51.0)
        Group("One week meter: the fixture's cases") {
            for ((label, d) in listOf(
                "on pace" to week(50.0, 50.0), "1 ahead" to week(51.0, 50.0), "25 ahead" to week(75.0, 50.0),
                "40 ahead" to week(90.0, 50.0), "tick in the first" to week(2.0, 5.0), "tick in the last" to week(96.0, 95.0),
            )) Wide(label) { DsPacingMeter(d, remaining = left(d)) }
            Wide("no reset known") { DsPacingMeter(DsMeterData(DsMeterKind.Week, Pacing.pace(70.0, 0, Pacing.WEEK_MS, now))) }
            Wide("five hours, 100 used") { DsPacingMeter(five(100.0, 80.0)) }
        }
        Group("The track alone, larger: segments, fill, the over stretch, the tick") {
            Cell("7, 70 used, 51 gone") { Big2 { DsMeterTrack(7, w.pace, DsDimens.MeterWeekW) } }
            Cell("5, compact") { Big2 { DsMeterTrack(5, five(64.0, 40.0).pace, DsDimens.MeterCompactW, compact = true) } }
        }
    }

    @Test
    @Config(qualifiers = "+w900dp-h1400dp")
    fun panelHeaders() = shootDs("ds-shell-panel-header", "Panel header and frame", "DsPanelHeader at the panel's own widths; the chat's folds at 591, 531, 496, 439, 396; every panel's at 520 and 360") {
        val working = DsPanelState(DsDotKind.Ok, "Working")
        for (wd in listOf(700, 590, 530, 495, 438, 395, 359)) {
            Wide("chat, $wd wide") {
                DsPanelFrame(Modifier.width(wd.dp), phone = false) {
                    DsPanelHeader("message-square", "Android API refactor of the transport", kind = "Chat", state = working, chat = true, named = true, onTitleClick = {}, onMore = {}, pinned = false, onPin = {}, full = false, onFull = {}, onClose = {}, phone = false) { fold ->
                        // The plan pill first, as the web's chat header has it; it goes into "…" with the tools under 360.
                        DsPlanPill(DsPlanStatus.Proposed, {})
                        if (fold.secrets) DsIconButton("key", "Secrets", {}, count = 2)
                        if (fold.textSize) DsButton("Aa", {}, small = true, variant = DsButtonVariant.Ghost)
                    }
                }
            }
        }
        for (wd in listOf(700, 519, 359)) {
            Wide("terminal, $wd wide") {
                DsPanelFrame(Modifier.width(wd.dp), phone = false) { DsPanelHeader("terminal", "npm run check", kind = "Terminal", state = DsPanelState(DsDotKind.Idle, "Exited"), onMore = {}, pinned = true, onPin = {}, full = false, onFull = {}, onClose = {}, phone = false) }
            }
        }
        Wide("plan pill: proposed, executing, rejected (tap opens the plan); planning; pressed") {
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3), verticalAlignment = Alignment.CenterVertically) {
                for (st in DsPlanStatus.entries) DsPlanPill(st, {})
                DsPlanPill(DsPlanStatus.Executing, {}, interactionSource = held(Press))
            }
        }
        Wide("files, 520 wide: Refresh, …, Pin, Full screen, Close") {
            DsPanelFrame(Modifier.width(520.dp), phone = false) { DsPanelHeader("folder", "Files", onMore = {}, pinned = false, onPin = {}, full = false, onFull = {}, onClose = {}, phone = false) { DsIconButton("refresh", "Refresh", {}) } }
        }
        Wide("close pressed once: Sure?; and in full screen (Leave full screen, no Close)") {
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                DsPanelFrame(Modifier.width(420.dp), phone = false) { DsPanelHeader("terminal", "build", kind = "Terminal", onMore = {}, onPin = {}, pinned = false, onFull = {}, full = false, onClose = {}, closeArmed = true, phone = false) }
                // Full screen: no frame, on --bg0.
                DsPanelFrame(Modifier.width(420.dp), phone = true) { DsPanelHeader("terminal", "build", kind = "Terminal", onMore = {}, onPin = {}, pinned = false, onFull = {}, full = true, onClose = {}, phone = false, frame = 0.dp) }
            }
        }
        Wide("the phone's header: 48, title 15, … and Close only") {
            DsPanelFrame(Modifier.width(412.dp), phone = true) { DsPanelHeader("message-square", "Android API", kind = "Chat", state = DsPanelState(DsDotKind.Warn, "Needs input"), chat = true, onMore = {}, onClose = {}, phone = true) }
        }
        Wide("the frame: at rest, focused, and the phone's (no border, --bg0)") {
            Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                for ((n, focused, phone) in listOf(Triple("rest", false, false), Triple("focused", true, false), Triple("phone", false, true))) {
                    DsPanelFrame(Modifier.size(200.dp, 90.dp), focused = focused, phone = phone) {
                        Column { DsPanelHeader("folder", n, onMore = {}, phone = false) }
                    }
                }
            }
        }
    }

    @Test
    fun stripAndBottomBar() = shootDs("ds-shell-strip-nav", "Open-panels strip, bottom bar", "DsStrip, DsChip (32, max 180), DsBottomNav (60)") {
        Wide("strip: selected chip, dots, the Workbench … at the end") {
            DsStrip(
                listOf(
                    DsChipData("a", "Android API", DsPanelState(DsDotKind.Warn, "Needs input")),
                    DsChipData("b", "npm run check", DsPanelState(DsDotKind.Ok, "Running")),
                    DsChipData("c", "Files"),
                    DsChipData("d", "A rather long title that has to give way"),
                ),
                selected = 1, onSelect = {},
                end = { DsIconButton("more", "Workbench", {}) },
            )
        }
        Group("Chips") {
            Cell("rest") { DsChip("Kanban", false, {}) }
            Cell("selected") { DsChip("Kanban", true, {}) }
            Cell("pressed") { DsChip("Kanban", false, {}, interactionSource = held(Press)) }
            Cell("with a parked dot") { DsChip("old chat", false, {}, dot = DsPanelState(DsDotKind.Parked, "Closed while idle")) }
        }
        val items = listOf(DsNavItem("workbench", "terminal", "Workbench"), DsNavItem("kanban", "kanban", "Kanban"), DsNavItem("git", "git-branch", "Git"), DsNavItem("inbox", "mail", "Inbox", 3), DsNavItem("more", "grid", "More"))
        Wide("the bottom bar: Workbench current, Inbox with its count") { DsBottomNav(items, "workbench", {}, insets = false) }
        Wide("More current, a count of 128") { DsBottomNav(items.map { if (it.key == "inbox") it.copy(count = 128) else it }, "more", {}, insets = false) }
    }

    @Test
    fun railAndPictures() = shootDs("ds-shell-rail", "Project rail, project picture", "DsRail (56), DsRailItem (36, radius 10), DsRailAdd, DsRailFootButton, DsProjectPicture") {
        val pic = remember { picture() }
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S6)) {
            Box(Modifier.height(420.dp)) {
                DsRail(foot = {
                    DsRailFootButton("chevrons-left", "Show project names", {}, iconModifier = Modifier)
                    DsRailFootButton("mail", "Inbox", {}, count = 3)
                }) {
                    DsRailItem("AT", "Atlas", true, {}, dot = DsPanelState(DsDotKind.Ok))
                    DsRailItem("CR", "crundi", false, {}, dot = DsPanelState(DsDotKind.Warn, "Needs input"))
                    DsRailItem("DH", "dhivo", false, {}, dot = DsPanelState(DsDotKind.Ok, "Working", live = true))
                    DsRailItem("KG", "kid-games", false, {}, dot = DsPanelState(DsDotKind.Parked))
                    DsRailItem("", "With its own icon", false, {}, image = pic)
                    DsRailItem("NO", "notes", false, {}, interactionSource = held(Press))
                    DsRailAdd({})
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Text("Down the rail: selected with its bar, needs input, working (still in pictures), parked, a picture, pressed, add", style = DsType.Meta)
                Group("DsProjectPicture: letters, 16, 24, 36, 64") {
                    for (s in DsPicSize.entries) Cell(s.name) { DsProjectPicture(null as ImageBitmap?, "AT", s) }
                }
                Group("A picture, at the same sizes") {
                    for (s in DsPicSize.entries) Cell(s.name) { DsProjectPicture(pic, "AT", s) }
                }
            }
        }
    }

    @Test
    fun jump() = shootDs("ds-shell-jump", "Jump list", "DsJumpList: in the tablet's dialog (560) and on the phone's whole screen; Up and Down move the highlight and go round") {
        val groups = listOf(
            DsJumpGroup("Panels", listOf(DsJumpItem("p1", "message-square", "Android API", "Chat"), DsJumpItem("p2", "terminal", "npm run check", "Terminal"))),
            DsJumpGroup("Chats", (1..10).map { DsJumpItem("c$it", "message-square", "Shell redesign, part $it", if (it % 2 == 0) "crundi · Working" else "atlas · Closed while idle") }),
            DsJumpGroup("Projects", listOf(DsJumpItem("j1", "folder", "Atlas"), DsJumpItem("j2", "folder", "crundi"))),
        )
        Wide("the tablet's dialog, no query") {
            Box(Modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeJump).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeJump).padding(DsDimens.Hairline + DsDimens.MenuPad)) {
                DsJumpList(groups, {}, {}, Modifier.height(300.dp), phone = false)
            }
        }
        Wide("phone: whole screen, square, Back; \"shell 1\"") {
            Box(Modifier.fillMaxWidth().height(200.dp).background(DsColors.Bg2).padding(DsDimens.JumpPad)) { DsJumpList(groups, {}, {}, Modifier.fillMaxSize(), phone = true, initialQuery = "shell 1") }
        }
        Wide("nothing matches") {
            Box(Modifier.fillMaxWidth().height(110.dp).background(DsColors.Bg2).padding(DsDimens.JumpPad)) { DsJumpList(groups, {}, {}, Modifier.fillMaxSize(), phone = true, initialQuery = "zebra") }
        }
    }

    @Test
    fun keysAndRing() = shootDs("ds-shell-keys", "Key tools, hold ring", "DsKeyTray: the 17 keys in 3 groups, 32 high; DsHoldRing: 8 slots of 48, 80 out") {
        Wide("the tray at 412") { DsKeyTray({}) }
        Group("A key") {
            Cell("rest") { DsTrayKey(DsKey("Ctrl C", "ctrl+c"), {}) }
            Cell("pressed") { DsTrayKey(DsKey("Ctrl C", "ctrl+c"), {}, interactionSource = held(Press)) }
            Cell("an arrow") { DsTrayKey(DsKey("", "ArrowLeft", "Left", arrow = 270f), {}) }
        }
        Wide("ring: finger towards Tab (lit, 1.2, edge kept)") {
            Box(Modifier.fillMaxWidth().height(250.dp).background(DsColors.Bg0).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard)) {
                val d = LocalDensity.current
                val c = with(d) { Offset(190.dp.toPx(), 125.dp.toPx()) }
                DsHoldRing(c, active = 5)
            }
        }
    }

    @Test
    @Config(qualifiers = "+w900dp-h1400dp")
    fun crop() = shootDs("ds-shell-crop", "Crop view", "DsCropView: the picture under a square frame, the scrim outside it; zoom 1x to 8x") {
        val pic = remember { picture(480, 320) }
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
            Column { DsCropView(pic, remember { DsCropState(480, 320) }, Modifier.width(240.dp), phone = false); Text("desktop 240, 1x", style = DsType.MonoSmall) }
        }
        Wide("phone: the width it is given, at most 320; zoomed 2.5x and moved") {
            val s = remember { DsCropState(480, 320).apply { zoomTo(2.5f); moveBy(60f, -20f) } }
            Box(Modifier.width(412.dp).height(520.dp)) { DsSheetSurface { DsCropView(pic, s, Modifier.fillMaxWidth(), phone = true) } }
        }
    }

    @Test
    fun connection() = shootDs("ds-shell-connection", "Connection dot, reconnect line", "DsConnection (never pulsing), DsReconnectLine (2 high)") {
        Group("The dot and its word") {
            for (s in DsConnState.entries) Cell(s.word) { DsConnection(s, {}) }
            Cell("no word (phone, under 740)") { DsConnection(DsConnState.Reconnecting, {}, word = false) }
            Cell("pressed") { DsConnection(DsConnState.Connected, {}, interactionSource = held(Press)) }
            Cell("open") { DsConnection(DsConnState.Connected, {}, open = true) }
        }
        for ((label, st) in listOf("reconnecting (still here: a full --warn line)" to DsReconnect.Busy, "offline" to DsReconnect.Off, "connected again (fades once)" to DsReconnect.Back)) {
            Wide(label) { Box(Modifier.fillMaxWidth().height(DsDimens.TopBar).background(DsColors.Bg0)) { DsReconnectLine(st, Modifier.align(Alignment.BottomStart)) } }
        }
    }

    // ─── The page's own pieces (as DsScreens') ───

    private fun shootDs(name: String, title: String, about: String, content: @Composable ColumnScope.() -> Unit) {
        require(Regex("^ds(-[a-z0-9]+)+$").matches(name)) { "Design system pictures are named ds-<what>: $name" }
        var page = 0
        var drawn = 0
        captureRoboImage(filePath = "build/outputs/screens/$name.png") {
            DsTheme {
                CompositionLocalProvider(LocalInspectionMode provides true, LocalAppServices provides FakeServices.default()) {
                    Box(Modifier.fillMaxSize().background(DsColors.Bg0).onSizeChanged { page = it.height }) {
                        Column(
                            Modifier.fillMaxWidth().wrapContentHeight(Alignment.Top, unbounded = true).onSizeChanged { drawn = it.height }.padding(DsDimens.S4),
                            verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
                        ) {
                            Column { Text(title, style = DsType.Label); Text(about, style = DsType.Meta) }
                            content()
                        }
                    }
                }
            }
        }
        assertTrue("$name is $drawn px tall and the page is $page: move some of it to a picture of its own", drawn in 1..page)
    }

    @Composable
    private fun Group(name: String, content: @Composable FlowRowScope.() -> Unit) {
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
            Text(name, style = DsType.Meta)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2), itemVerticalAlignment = Alignment.Bottom, content = content)
        }
    }

    @Composable
    private fun Cell(label: String, content: @Composable () -> Unit) {
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
            Row(verticalAlignment = Alignment.CenterVertically) { content() }
            Text(label, style = DsType.MonoSmall, maxLines = 1)
        }
    }

    @Composable
    private fun Wide(label: String, content: @Composable () -> Unit) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
            content()
            Text(label, style = DsType.MonoSmall, maxLines = 1)
        }
    }

    /** Drawn at twice the size, to see the track's parts. */
    @Composable
    private fun Big2(content: @Composable () -> Unit) {
        val d = LocalDensity.current
        CompositionLocalProvider(LocalDensity provides Density(d.density * 2, d.fontScale), content = content)
    }

    @Composable
    private fun held(now: Interaction): MutableInteractionSource = remember(now) {
        object : MutableInteractionSource {
            override val interactions: Flow<Interaction> = flowOf(now)
            override suspend fun emit(interaction: Interaction) {}
            override fun tryEmit(interaction: Interaction): Boolean = true
        }
    }

    /** A test picture: stripes and a disc, so where the crop stands can be seen. */
    private fun picture(w: Int = 128, h: Int = 128): ImageBitmap {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(b)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        c.drawColor(0xFF1E3A5F.toInt())
        p.color = 0xFF2F5D8A.toInt()
        var x = 0
        while (x < w) { c.drawRect(x.toFloat(), 0f, (x + w / 16).toFloat(), h.toFloat(), p); x += w / 8 }
        p.color = 0xFFFBBF24.toInt()
        c.drawCircle(w / 2f, h / 2f, minOf(w, h) / 4f, p)
        p.color = 0xFF818CF8.toInt()
        c.drawCircle(w / 2f, h / 2f, minOf(w, h) / 8f, p)
        return b.asImageBitmap()
    }

    private companion object {
        val Press: Interaction = PressInteraction.Press(Offset.Zero)
    }
}
