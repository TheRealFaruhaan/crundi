package mv.obitech.crundi.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertWidthIsEqualTo
import androidx.compose.ui.test.hasNoClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.ui.ds.DsBottomNav
import mv.obitech.crundi.ui.ds.DsChip
import mv.obitech.crundi.ui.ds.DsChipData
import mv.obitech.crundi.ui.ds.DsConnState
import mv.obitech.crundi.ui.ds.DsConnection
import mv.obitech.crundi.ui.ds.DsCropState
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.DsJumpGroup
import mv.obitech.crundi.ui.ds.DsJumpItem
import mv.obitech.crundi.ui.ds.DsJumpList
import mv.obitech.crundi.ui.ds.DsJumpRow
import mv.obitech.crundi.ui.ds.DsKeyGroups
import mv.obitech.crundi.ui.ds.DsKeyTray
import mv.obitech.crundi.ui.ds.DsMeterData
import mv.obitech.crundi.ui.ds.DsMeterKind
import mv.obitech.crundi.ui.ds.DsMeters
import mv.obitech.crundi.ui.ds.DsNavItem
import mv.obitech.crundi.ui.ds.DsPanelFold
import mv.obitech.crundi.ui.ds.DsPanelFrame
import mv.obitech.crundi.ui.ds.DsPanelHeader
import mv.obitech.crundi.ui.ds.DsPanelState
import mv.obitech.crundi.ui.ds.DsPlanPill
import mv.obitech.crundi.ui.ds.DsPlanStatus
import mv.obitech.crundi.ui.ds.DsRail
import mv.obitech.crundi.ui.ds.DsRailAdd
import mv.obitech.crundi.ui.ds.DsRailItem
import mv.obitech.crundi.ui.ds.DsRingSlots
import mv.obitech.crundi.ui.ds.DsStrip
import mv.obitech.crundi.ui.ds.Pacing
import mv.obitech.crundi.ui.ds.dsJumpEmpty
import mv.obitech.crundi.ui.ds.dsJumpRows
import mv.obitech.crundi.ui.ds.dsMetersLabel
import mv.obitech.crundi.ui.ds.dsPlanColor
import mv.obitech.crundi.ui.ds.dsPlanStatus
import mv.obitech.crundi.ui.ds.dsProjectLetters
import mv.obitech.crundi.ui.ds.dsRingPick
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The shell's shared components (phase 2, the build spec's 2.4): their sizes
 * and states, what a finger and a screen reader meet, the pure rules under
 * them (the panel header's folds, the jump list's filter, the crop's sums, the
 * hold ring's pick), and that none of them draws while the screen is still.
 * How they look is in the ds-shell-* pictures (DsShellScreens).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class DsShellComponentsTest {
    @get:Rule val compose = createComposeRule()

    private val now = 1_797_249_600_000L
    private val week = DsMeterData(DsMeterKind.Week, Pacing.pace(70.0, now + 296_352_000L, Pacing.WEEK_MS, now))
    private val five = DsMeterData(DsMeterKind.FiveHours, Pacing.pace(3.0, now + 15_120_000L, Pacing.FIVE_HOURS_MS, now))

    @Test
    fun theShellSizesAreTheSpecs() {
        assertEquals(44.dp, DsDimens.TopBar); assertEquals(48.dp, DsDimens.TopBarPhone)
        assertEquals(56.dp, DsDimens.Rail); assertEquals(240.dp, DsDimens.RailExpanded)
        assertEquals(40.dp, DsDimens.Tabs); assertEquals(40.dp, DsDimens.PanelHeader)
        assertEquals(44.dp, DsDimens.Strip); assertEquals(60.dp, DsDimens.BottomNav)
        assertEquals(641.dp, DsDimens.ShellPhoneBelow)
    }

    @Test
    fun theMetersAreOneTargetThatSaysBoth() {
        var opened = 0
        compose.setContent { DsTheme { Column { DsMeters(five, week, { opened++ }, Modifier.testTag("desk")); DsMeters(five, week, { opened++ }, Modifier.testTag("phone"), compact = true) } } }
        compose.onNodeWithTag("desk").assertHeightIsEqualTo(DsDimens.MetersH)
        compose.onNodeWithTag("phone").assertHeightIsEqualTo(DsDimens.MetersHPhone)
        compose.onAllNodesWithContentDescription("Usage: 5 hours 3%, 13 under pace, week 70%, 19 ahead of pace").assertCountEquals(2)
        compose.onNodeWithTag("desk").performClick()
        compose.onNodeWithTag("phone").performClick()
        compose.runOnIdle { assertEquals(2, opened) }
        assertEquals("Usage unavailable", dsMetersLabel(null, null))
        assertEquals("Usage: 5 hours 3%, 13 under pace, week 70%, 19 ahead of pace, last known", dsMetersLabel(five, week, stale = true))
        val onPace = DsMeterData(DsMeterKind.Week, Pacing.pace(50.0, now + Pacing.WEEK_MS / 2, Pacing.WEEK_MS, now))
        val unknown = DsMeterData(DsMeterKind.FiveHours, Pacing.pace(64.0, now - 60_000, Pacing.FIVE_HOURS_MS, now))
        assertEquals("Usage: 5 hours 64%, week 50%, on pace", dsMetersLabel(unknown, onPace))
        // One of the two missing: never "0%".
        assertEquals("Usage: 5 hours unknown, week 70%, 19 ahead of pace", dsMetersLabel(null, week))
        assertEquals("Usage unavailable: the server sent no usage", dsMetersLabel(null, null, reason = "the server sent no usage"))
    }

    @Test
    fun noSampleSaysUsageUnavailableOnTheDesktopAndNoPercentOnThePhone() {
        compose.setContent { DsTheme { Column { DsMeters(null, null, {}); DsMeters(null, null, {}, compact = true) } } }
        compose.onNodeWithText("Usage unavailable", useUnmergedTree = true).assertIsDisplayed()
        compose.onAllNodesWithText("0%", useUnmergedTree = true).assertCountEquals(0)
    }

    @Test
    fun thePanelHeaderFoldsByItsOwnWidth() {
        fun at(w: Int, chat: Boolean = false) = DsPanelFold.of(w.dp, chat)
        // Every panel: the kind goes under 520, the tools join "…" under 360.
        assertTrue(at(520).kind); assertFalse(at(519).kind)
        assertTrue(at(360).tools && at(360).pinFull); assertFalse(at(359).tools || at(359).pinFull)
        // The chat panel's own numbers.
        assertTrue(at(591, true).textSize && at(591, true).pinFull); assertFalse(at(590, true).textSize || at(590, true).pinFull)
        assertTrue(at(531, true).kind); assertFalse(at(530, true).kind)
        assertTrue(at(496, true).word); assertFalse(at(495, true).word)
        assertTrue(at(439, true).secrets); assertFalse(at(438, true).secrets)
        // No title floor (the web's C2): the title truncates first, at any width.
        // Panel widths: the header in a framed panel is 2 narrower, and folds at the panel's 520.
        // The phone: "…" and Close only.
        val phone = DsPanelFold.of(400.dp, phone = true)
        assertFalse(phone.tools || phone.pinFull || phone.kind)
    }

    @Test
    @Config(qualifiers = "w900dp-h1400dp")
    fun thePanelHeaderKeepsItsOrderAndItsTwoStepClose() {
        val seen = ArrayList<String>()
        compose.setContent {
            DsTheme {
                var armed by remember { mutableStateOf(false) }
                var full by remember { mutableStateOf(false) }
                Column {
                    Box(Modifier.width(700.dp)) {
                        DsPanelHeader(
                            "terminal", "build", Modifier.testTag("head"), kind = "Terminal", state = DsPanelState(DsDotKind.Ok, "Working"),
                            onMore = { seen += "more" }, pinned = true, onPin = { seen += "pin" }, full = full, onFull = { full = !full; seen += "full" },
                            onClose = { if (armed) seen += "closed" else armed = true }, closeArmed = armed, phone = false,
                        )
                    }
                }
            }
        }
        compose.onNodeWithTag("head").assertHeightIsEqualTo(DsDimens.PanelHeader)
        compose.onNodeWithText("Terminal", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText("Working", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithContentDescription("More").performClick()
        compose.onNodeWithContentDescription("Pin size and position").performClick()
        compose.onNodeWithContentDescription("Close").performClick()
        compose.onNodeWithText("Sure?").performClick()
        compose.onNodeWithContentDescription("Full screen").performClick()
        // In full screen: "Leave full screen", and no Close.
        compose.onNodeWithContentDescription("Leave full screen").assertIsDisplayed()
        compose.onAllNodesWithContentDescription("Close").assertCountEquals(0)
        compose.onAllNodesWithText("Sure?").assertCountEquals(0)
        compose.runOnIdle { assertEquals(listOf("more", "pin", "closed", "full"), seen) }
    }

    @Test
    @Config(qualifiers = "w900dp-h1400dp")
    fun theFoldsArePanelWidthsInsideTheFrame() {
        compose.setContent {
            DsTheme {
                Column {
                    DsPanelFrame(Modifier.width(520.dp), phone = false) { DsPanelHeader("terminal", "a", kind = "Kind at 520", onMore = {}, phone = false) }
                    DsPanelFrame(Modifier.width(519.dp), phone = false) { DsPanelHeader("terminal", "b", kind = "Kind at 519", onMore = {}, phone = false) }
                }
            }
        }
        compose.onNodeWithText("Kind at 520", useUnmergedTree = true).assertIsDisplayed()
        compose.onAllNodesWithText("Kind at 519", useUnmergedTree = true).assertCountEquals(0)
    }

    @Test
    fun thePhoneHeaderIsMoreAndCloseOnly() {
        compose.setContent {
            DsTheme {
                DsPanelHeader("message-square", "Android API", Modifier.testTag("head"), kind = "Chat", chat = true, onMore = {}, pinned = false, onPin = {}, full = false, onFull = {}, onClose = {}, phone = true) {
                    Text("per-panel")
                }
            }
        }
        compose.onNodeWithTag("head").assertHeightIsEqualTo(DsDimens.PhPhone)
        compose.onNodeWithContentDescription("Panel options").assertIsDisplayed()
        compose.onNodeWithContentDescription("Close").assertIsDisplayed()
        compose.onAllNodesWithContentDescription("Pin size and position").assertCountEquals(0)
        compose.onAllNodesWithContentDescription("Full screen").assertCountEquals(0)
        compose.onAllNodesWithText("per-panel").assertCountEquals(0)
        compose.onAllNodesWithText("Chat").assertCountEquals(0)
    }

    @Test
    fun theStripSelectsAChipAndTheBottomBarATab() {
        compose.setContent {
            DsTheme {
                var at by remember { mutableIntStateOf(0) }
                var tab by remember { mutableStateOf("workbench") }
                Column {
                    DsStrip(listOf(DsChipData("a", "Android API", DsPanelState(DsDotKind.Warn, "Needs input")), DsChipData("b", "build")), at, { at = it }, Modifier.testTag("strip"))
                    DsBottomNav(
                        listOf(DsNavItem("workbench", "terminal", "Workbench"), DsNavItem("kanban", "kanban", "Kanban"), DsNavItem("git", "git-branch", "Git"), DsNavItem("inbox", "mail", "Inbox", 3), DsNavItem("more", "grid", "More")),
                        tab, { tab = it }, Modifier.testTag("nav"), insets = false,
                    )
                }
            }
        }
        compose.onNodeWithTag("strip").assertHeightIsEqualTo(DsDimens.Strip)
        compose.onNodeWithTag("nav").assertHeightIsEqualTo(DsDimens.BottomNav)
        compose.onNodeWithText("Android API").assertIsSelected()
        compose.onNodeWithText("build").assertIsNotSelected().performClick().assertIsSelected()
        compose.onNodeWithText("Android API").assertIsNotSelected()
        compose.onNodeWithContentDescription("Workbench").assertIsSelected()
        compose.onNodeWithContentDescription("Inbox, 3").performClick().assertIsSelected()
        compose.onNodeWithContentDescription("Workbench").assertIsNotSelected()
    }

    @Test
    fun aChipIs32HighAndTheRailIs56Wide() {
        compose.setContent {
            DsTheme {
                Column {
                    DsChip("A rather long panel title that will not fit in its chip", true, {}, Modifier.testTag("chip"))
                    DsRail(Modifier.testTag("rail")) { DsRailItem("AT", "Atlas", false, {}); DsRailAdd({}) }
                }
            }
        }
        compose.onNodeWithTag("chip").assertHeightIsEqualTo(DsDimens.ChipH).assertWidthIsEqualTo(DsDimens.ChipMaxW)
        compose.onNodeWithTag("rail").assertWidthIsEqualTo(DsDimens.Rail)
    }

    @Test
    fun aRailItemSelectsOnATapAndOpensItsMenuOnALongPress() {
        val seen = ArrayList<String>()
        compose.setContent {
            DsTheme {
                DsRail {
                    DsRailItem("AT", "Atlas · 2 of 3 services running", true, { seen += "select" }, dot = DsPanelState(DsDotKind.Ok), onLongClick = { seen += "menu" })
                    DsRailAdd({ seen += "add" })
                }
            }
        }
        compose.onNodeWithContentDescription("Atlas · 2 of 3 services running").assertIsSelected().performClick()
        compose.onNodeWithContentDescription("Atlas · 2 of 3 services running").performTouchInput { longClick() }
        compose.onNodeWithContentDescription("Add project").performClick()
        compose.runOnIdle { assertEquals(listOf("select", "menu", "add"), seen) }
        // One rule on every client (the web's projectInitials).
        assertEquals("AT", dsProjectLetters("Atlas"))
        assertEquals("DS", dsProjectLetters("dhivo-socials"))
        assertEquals("CR", dsProjectLetters("crundi"))
        assertEquals("MC", dsProjectLetters("my-cool_project"))
        assertEquals("FC", dsProjectLetters("faruhaan.com"))
        assertEquals("HA", dsProjectLetters("home automation"))
        assertEquals("A", dsProjectLetters("a"))
        // ASCII letters and digits only: a name of other letters gives "?", a mixed one its ASCII part.
        assertEquals("?", dsProjectLetters("ß"))
        assertEquals("?", dsProjectLetters(""))
        assertEquals("V2", dsProjectLetters("é v2"))
    }

    @Test
    fun theKeyTrayHasTheSeventeenKeysAndSendsTodaysNames() {
        assertEquals(listOf(3, 7, 7), DsKeyGroups.map { it.size })
        val sent = ArrayList<String>()
        compose.setContent { DsTheme { DsKeyTray({ sent += it }) } }
        for (k in DsKeyGroups.flatten()) compose.onNodeWithContentDescription(k.said).assertHeightIsEqualTo(DsDimens.KeyH).performClick()
        compose.runOnIdle {
            assertEquals(
                listOf("Escape", "Tab", "shift+tab", "ctrl+c", "ctrl+z", "ctrl+a", "ctrl+e", "ctrl+d", "ctrl+l", "Space", "Home", "End", "ArrowUp", "ArrowLeft", "Enter", "ArrowRight", "ArrowDown"),
                sent,
            )
        }
    }

    /**
     * F175, the design system's answer 28: wrapped on a phone, groups are 12 apart down as well as across, and a
     * group's own wrapped rows 6 apart, so a wrapped group still reads as one.
     */
    @Test
    fun theWrappedKeyTrayPartsItsGroups() {
        compose.setContent { DsTheme { Box(Modifier.width(300.dp)) { DsKeyTray({}) } } }
        fun box(said: String) = compose.onNodeWithContentDescription(said).fetchSemanticsNode().boundsInRoot
        val density = compose.density.density
        fun dp(px: Float) = Math.round(px / density)
        val esc = box("Escape"); val ctrlC = box("Ctrl C")
        // The Ctrl group does not fit beside the first at 300: it starts a row 12 below.
        assertTrue(ctrlC.top > esc.top)
        assertEquals(12, dp(ctrlC.top - esc.bottom))
        // Its own keys wrap 6 apart.
        val wrapped = DsKeyGroups[1].map { box(it.said) }.first { it.top > ctrlC.top }
        assertEquals(6, dp(wrapped.top - ctrlC.bottom))
    }

    @Test
    fun theHoldRingPicksByAngleAndCancelsInTheMiddle() {
        val c = Offset(500f, 500f)
        val r = 200f
        fun pick(dx: Float, dy: Float) = dsRingPick(c, Offset(500f + dx, 500f + dy), r)?.let { DsRingSlots[it].send }
        assertNull(pick(10f, 10f))
        assertEquals("ArrowUp", pick(0f, -150f))
        assertEquals("ArrowRight", pick(150f, 0f))
        assertEquals("ArrowDown", pick(0f, 150f))
        assertEquals("ArrowLeft", pick(-150f, 0f))
        assertEquals("Escape", pick(-120f, -120f))
        assertEquals("Tab", pick(120f, -120f))
        assertEquals("ctrl+c", pick(-120f, 120f))
        assertEquals("Enter", pick(120f, 120f))
    }

    @Test
    fun theCropAlwaysCoversItsSquareAndSaysWhenItWasLeftAlone() {
        val sq = DsCropState(400, 400)
        assertTrue("a square picture nobody touched goes up as it is", sq.untouched())
        sq.moveBy(50f, 0f)
        assertTrue("at 1x a square picture cannot move", sq.rect().left == 0f)
        assertFalse(sq.untouched())

        val wide = DsCropState(1200, 600)
        assertFalse("a picture that is not square is always cropped", wide.untouched())
        assertEquals(600f, wide.side)
        assertEquals(300f, wide.rect().left)
        wide.moveBy(-1000f, 0f)
        assertEquals("held at the picture's left edge", 0f, wide.rect().left)
        wide.zoomTo(20f)
        assertEquals("zoom is held at 8x", 8f, wide.zoom)
        assertEquals(75f, wide.side)
        wide.zoomTo(0.2f)
        assertEquals(1f, wide.zoom)
        // 512, the crop's own size when smaller, never under 32.
        assertEquals(512, DsCropState(2000, 2000).outputSide())
        assertEquals(300, DsCropState(300, 300).outputSide())
        assertEquals(32, DsCropState(16, 16).outputSide())
    }

    @Test
    fun theJumpListGroupsCapsAndMatchesEveryWord() {
        val chats = (1..11).map { DsJumpItem("c$it", "message-square", "Chat number $it", "atlas") }
        val groups = listOf(
            DsJumpGroup("Panels", listOf(DsJumpItem("p1", "terminal", "build"), DsJumpItem("p2", "message-square", "Android API"))),
            DsJumpGroup("Chats", chats),
            DsJumpGroup("Tabs", listOf(DsJumpItem("t1", "git-branch", "Git"))),
        )
        val all = dsJumpRows(groups, "")
        assertEquals(DsJumpRow.Head("Panels"), all[0])
        assertTrue("a group shows 8, then Show 3 more", all.contains(DsJumpRow.More("Chats", 3)))
        assertEquals(8, all.count { it is DsJumpRow.Item && it.item.key.startsWith("c") })
        assertEquals(11, dsJumpRows(groups, "", expanded = setOf("Chats")).count { it is DsJumpRow.Item && it.item.key.startsWith("c") })
        // Every word of the query, in any case, in the title or its meta (a chat's project).
        val hit = dsJumpRows(groups, "ATLAS number 1")
        assertEquals(listOf("c1", "c10", "c11"), hit.filterIsInstance<DsJumpRow.Item>().map { it.item.key })
        assertTrue("a group with no match is not shown", hit.none { it == DsJumpRow.Head("Panels") })
        assertTrue(dsJumpRows(groups, "zebra").isEmpty())
        assertEquals("Nothing matches \u201Czebra\u201D", dsJumpEmpty(" zebra "))
    }

    @Test
    @Config(qualifiers = "w900dp-h1400dp")
    fun theDesktopMetersDrawAMissingOneEmptyInItsPlace() {
        compose.setContent { DsTheme { DsMeters(null, week, {}) } }
        compose.onNodeWithText("5 hours", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText("70%", useUnmergedTree = true).assertIsDisplayed()
        compose.onAllNodesWithText("0%", useUnmergedTree = true).assertCountEquals(0)
    }

    private val jumpGroups = listOf(
        DsJumpGroup("Panels", listOf(DsJumpItem("p1", "terminal", "build"), DsJumpItem("p2", "message-square", "Android API"))),
        DsJumpGroup("Chats", (1..11).map { DsJumpItem("c$it", "message-square", "Chat number $it", "atlas") }),
    )

    @Test
    fun theJumpListOpensAtItsTopWithTheFirstHeading() {
        compose.setContent { DsTheme { DsJumpList(jumpGroups, {}, {}, Modifier.height(300.dp), phone = false) } }
        compose.onNodeWithText("Panels").assertIsDisplayed()
        compose.onNodeWithText("build").assertIsSelected()
    }

    @OptIn(ExperimentalTestApi::class)
    @Test
    @Config(qualifiers = "w900dp-h1400dp")
    fun upAndDownGoRoundTypingClosesShowMoreAndEscClosesTheList() {
        var closed = 0
        // Tall enough that every row is composed, so each can be found.
        compose.setContent { DsTheme { DsJumpList(jumpGroups, {}, { closed++ }, Modifier.height(900.dp), phone = false) } }
        val field = compose.onNode(hasSetTextAction())
        // Up from the first goes round to the last: "Show 3 more".
        field.performKeyInput { pressKey(Key.DirectionUp) }
        compose.onNodeWithText("Show 3 more").assertIsSelected()
        field.performKeyInput { pressKey(Key.DirectionDown) }
        compose.onNodeWithText("build").assertIsSelected()
        // Open the group, then type: it closes again.
        compose.onNodeWithText("Show 3 more").performClick()
        compose.onNodeWithText("Chat number 11").assertExists()
        field.performTextInput("chat")
        compose.onAllNodesWithText("Chat number 11").assertCountEquals(0)
        compose.onNodeWithText("Show 3 more").assertExists()
        // The Esc keycap closes, when tapped.
        compose.onNodeWithText("Esc").performClick()
        compose.runOnIdle { assertEquals(1, closed) }
    }

    @Test
    fun theCropZoomsRoundThePointBetweenTheFingers() {
        val s = DsCropState(1000, 1000)
        val before = s.rect()
        // A point a quarter across and down the frame stays over the same spot of the picture.
        val spotX = before.left + .25f * before.side
        val spotY = before.top + .25f * before.side
        s.zoomAt(2f, .25f, .25f)
        val after = s.rect()
        assertEquals(500f, after.side)
        assertEquals(spotX, after.left + .25f * after.side, 0.01f)
        assertEquals(spotY, after.top + .25f * after.side, 0.01f)
        // Zooming round the middle keeps the middle.
        val m = DsCropState(1000, 1000).apply { zoomAt(4f, .5f, .5f) }
        assertEquals(500f, m.cx, 0.01f)
    }

    @Test
    fun thePlanPillHasTodaysWordsAndColoursAndOpensThePlan() {
        assertEquals(DsPlanStatus.Proposed, dsPlanStatus("proposed", "default"))
        assertEquals(DsPlanStatus.Executing, dsPlanStatus("executing", "plan"))
        assertEquals(DsPlanStatus.Rejected, dsPlanStatus("rejected", null))
        assertEquals(DsPlanStatus.Planning, dsPlanStatus("", "plan"))
        assertNull(dsPlanStatus(null, "default"))
        assertEquals(listOf("Plan", "Plan", "Plan", "Planning"), DsPlanStatus.entries.map { it.word })
        assertEquals(DsColors.Warn, dsPlanColor(DsPlanStatus.Proposed))
        assertEquals(DsColors.Ok, dsPlanColor(DsPlanStatus.Executing))
        assertEquals(DsColors.T3, dsPlanColor(DsPlanStatus.Rejected))
        assertEquals(DsColors.CruListen, dsPlanColor(DsPlanStatus.Planning))
        var opened = 0
        compose.setContent { DsTheme { Column { DsPlanPill(DsPlanStatus.Proposed, { opened++ }); DsPlanPill(DsPlanStatus.Planning, { opened += 100 }) } } }
        compose.onNodeWithContentDescription("Plan awaiting your approval: click to read it").assertHeightIsEqualTo(DsDimens.HPill).assertHasClickAction().performClick()
        // Planning has nothing to read: it takes no press.
        compose.onNodeWithContentDescription("Plan mode: Claude is working one out").assert(hasNoClickAction())
        compose.runOnIdle { assertEquals(1, opened) }
    }

    @Test
    @Config(qualifiers = "w900dp-h1400dp")
    fun thePlanPillFoldsWithTheChatsToolsUnder360() {
        compose.setContent {
            DsTheme {
                Column {
                    DsPanelFrame(Modifier.width(700.dp), phone = false) { DsPanelHeader("message-square", "wide", chat = true, onMore = {}, phone = false) { DsPlanPill(DsPlanStatus.Executing, {}, Modifier.testTag("plan-wide")) } }
                    DsPanelFrame(Modifier.width(359.dp), phone = false) { DsPanelHeader("message-square", "narrow", chat = true, onMore = {}, phone = false) { DsPlanPill(DsPlanStatus.Executing, {}, Modifier.testTag("plan-narrow")) } }
                }
            }
        }
        compose.onNodeWithTag("plan-wide").assertIsDisplayed()
        compose.onAllNodes(hasTestTag("plan-narrow")).assertCountEquals(0)
    }

    @Test
    fun theConnectionSaysItsWord() {
        compose.setContent { DsTheme { Column { DsConnection(DsConnState.Connected, {}); DsConnection(DsConnState.Offline, {}, word = false) } } }
        compose.onNodeWithText("Connected", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithContentDescription("Offline").assertIsDisplayed()
        compose.onAllNodesWithText("Offline", useUnmergedTree = true).assertCountEquals(0)
    }
}
