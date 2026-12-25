package mv.obitech.crundi.ui

import android.content.Context
import android.content.res.Configuration
import androidx.activity.OnBackPressedDispatcher
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.click
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.screens.FixedClock
import mv.obitech.crundi.ui.ds.DsDotKind
import mv.obitech.crundi.ui.ds.STALE_WORDS
import mv.obitech.crundi.ui.shell.AccessGlance
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.Connection
import mv.obitech.crundi.ui.shell.ICON_CHECKING
import mv.obitech.crundi.ui.shell.IconSupport
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellData
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.shell.ShellSheet
import mv.obitech.crundi.ui.shell.ShellTabs
import mv.obitech.crundi.ui.shell.TabGroup
import mv.obitech.crundi.ui.shell.TelegramState
import mv.obitech.crundi.ui.shell.connWords
import mv.obitech.crundi.ui.shell.iconSupport
import mv.obitech.crundi.ui.shell.meterData
import mv.obitech.crundi.ui.shell.moreMarks
import mv.obitech.crundi.ui.shell.projectDot
import mv.obitech.crundi.ui.shell.projectSentence
import mv.obitech.crundi.ui.shell.railDropAt
import mv.obitech.crundi.ui.shell.telegramLine
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The phase 2 shell (docs/build/redesign-2.md 8.2): a window under 641 dp is the phone shell (bottom bar), 641
 * and wider the desktop shell (rail and tabs, Q1, Q22); the bottom bar's five items; More's list is every tab
 * not in the bar; the tab bar lists every tab, Homepool and Workers included (Q9d); Remove project and Icon…
 * in the project menu; the meters worked out at the sample's arrival.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class ShellTest {
    @get:Rule val compose = createComposeRule()

    private fun draw(sheet: ShellSheet? = null, menuFor: String? = null, callbacks: ShellCallbacks = ShellCallbacks(), data: ShellData = FakeServices.shellData) {
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default(data)) {
                ShellScaffold(data, Area.Workbench, true, callbacks, startSheet = sheet, startMenuFor = menuFor) { Text("content") }
            }
        }
    }

    @Test
    @Config(qualifiers = "w640dp-h900dp")
    fun at640TheShellIsThePhones() {
        draw()
        // The bottom bar's five items, Workbench current.
        for (label in listOf("Workbench", "Kanban", "Git", "More")) compose.onNodeWithContentDescription(label).assertIsDisplayed()
        compose.onNodeWithContentDescription("Workbench").assertIsSelected()
        // No rail and no tab bar.
        compose.onAllNodesWithContentDescription("Show project names").assertCountEquals(0)
        compose.onAllNodesWithText("This server").assertCountEquals(0)
    }

    @Test
    @Config(qualifiers = "w641dp-h900dp")
    fun at641TheShellIsTheDesktops() {
        draw()
        compose.onNodeWithContentDescription("Show project names").assertIsDisplayed()
        compose.onAllNodesWithContentDescription("More").assertCountEquals(0)
        // The tab bar is there (what fits; the rest in More).
        compose.onNodeWithText("Workbench").assertIsDisplayed()
    }

    @Test
    fun theTabsAreTheWebsInItsOrder() {
        assertEquals(
            listOf("workbench", "git", "files", "kanban", "notes", "mindmap", "media", "panels", "factories", "schedules", "services", "docker", "homepool", "workers", "browsers", "info", "secrets", "settings"),
            ShellTabs.all.map { it.key },
        )
        assertEquals(10, ShellTabs.all.count { it.group == TabGroup.Project })
        // More is every tab not in the bottom bar, in the same order.
        assertEquals(ShellTabs.shown(true).filter { it.key !in setOf("workbench", "kanban", "git") }, ShellTabs.more(true))
        // With no project, only the global tabs (as today).
        assertTrue(ShellTabs.shown(false).all { it.global })
        // What is the owner's is not offered a collaborator: the server refuses it (N15, F52; CollabOffersTest).
        assertEquals(ShellTabs.shown(true).filter { it.key !in ShellTabs.collabHidden }, ShellTabs.shown(true, collaborator = true))
        assertTrue(ShellTabs.more(true, collaborator = true).none { it.key == "notes" })
        assertEquals(ShellTabs.Homepool, ShellTabs.of("settings/homepool"))
        assertEquals("kanban", ShellTabs.of("kanban")?.key)
    }

    @Test
    fun theMoreSheetListsEveryOtherTab() {
        draw(sheet = ShellSheet.More)
        compose.onNodeWithText("Jump to…").assertIsDisplayed()
        // "Widgets" is both the tab and the chips' group heading (as the web's More).
        for (t in ShellTabs.more(true)) compose.onAllNodesWithText(t.label).assertCountEquals(if (t.label == "Widgets") 2 else 1)
    }

    @Test
    fun theProjectMenuOffersIconAndRemove() {
        val seen = ArrayList<String>()
        draw(sheet = ShellSheet.ProjectMenu, menuFor = "crundi", callbacks = ShellCallbacks(onProjectIcon = { seen += "icon:$it" }, onRemoveProject = { seen += "remove:$it" }))
        compose.onNodeWithText("Icon…").performClick()
        compose.runOnIdle { assertEquals(listOf("icon:crundi"), seen) }
    }

    @Test
    fun removeAsksFirst() {
        val seen = ArrayList<String>()
        draw(sheet = ShellSheet.ProjectMenu, menuFor = "crundi", callbacks = ShellCallbacks(onRemoveProject = { seen += it }))
        compose.onNodeWithText("Remove project…").performClick()
        compose.onNodeWithText("Remove crundi?").assertIsDisplayed()
        // The web's words and rows (shlRemoveProject): what stays, then Remove and Cancel.
        compose.onNodeWithText("Its files stay where they are.").assertIsDisplayed()
        compose.onNodeWithText("Cancel").assertIsDisplayed()
        compose.onNodeWithText("Remove").performClick()
        compose.runOnIdle { assertEquals(listOf("crundi"), seen) }
    }

    @Test
    fun theMetersAreWorkedOutAtTheSamplesArrival() {
        val (five, week) = meterData(FakeServices.shellData.usage)
        assertEquals(39.0, five!!.pace.used, 0.01)
        assertEquals(61.0, week!!.pace.used, 0.01)
        assertTrue(week.pace.known)
        // A window the server did not send is null: drawn empty, said "unknown".
        val noFive = meterData(FakeServices.shellData.usage!!.copy(hasFiveHour = false))
        assertNull(noFive.first)
        assertEquals(Pair(null, null), meterData(null))
        // The pace does not depend on the clock: the same sample gives the same tick whenever it is drawn.
        assertEquals(week.pace, meterData(FakeServices.shellData.usage!!.copy(arrivedAt = FixedClock.NOW)).second!!.pace)
    }

    /** A collaborator's bar has their own access, to read and not to press, and never the account's usage. */
    @Test
    fun aCollaboratorSeesTheirAccessAndNotTheAccountsUsage() {
        draw(data = FakeServices.shellData.copy(collaborator = true, access = AccessGlance(endsAt = 0, used = 1_000, limit = 4_000)))
        compose.onNodeWithContentDescription("Access. Tokens: 1k of 4k (25%)").assertIsDisplayed().assertHasNoClickAction()
        compose.onAllNodesWithContentDescription("Usage", substring = true).assertCountEquals(0)
    }

    /** An older server does not say what a collaborator's access is: no meter. */
    @Test
    fun anOlderServerShowsACollaboratorNoMeter() {
        draw(data = FakeServices.shellData.copy(collaborator = true))
        for (words in listOf("Access", "Usage")) compose.onAllNodesWithContentDescription(words, substring = true).assertCountEquals(0)
    }

    @Test
    fun aProjectsDotFollowsQ4() {
        val (working, running, needs) = FakeServices.projects.let { Triple(it[0], it[1], it[2]) }
        assertEquals(DsDotKind.Ok, projectDot(working)!!.dot)
        assertTrue(projectDot(working)!!.live)
        assertEquals(DsDotKind.Ok, projectDot(running)!!.dot)
        assertEquals(DsDotKind.Warn, projectDot(needs)!!.dot)
        assertEquals(DsDotKind.Parked, projectDot(FakeServices.projects[3])!!.dot)
        assertTrue(projectSentence(working).contains("2 of 3 services running"))
    }

    /** More, as the web's: Jump to…, the tools, This server, Widgets and each chip, then Telegram offline, which opens the connection sheet. */
    @Test
    @Config(qualifiers = "w390dp-h1500dp")
    fun moreListsTheChipsAndTelegramOpensTheConnection() {
        val seen = ArrayList<String>()
        draw(sheet = ShellSheet.More, data = FakeServices.shellData.copy(telegram = TelegramState(configured = true, connected = false)), callbacks = ShellCallbacks(onChip = { seen += it }))
        compose.onAllNodesWithText("Widgets").assertCountEquals(2)
        compose.onNodeWithText("The bot is set up but not connected").assertIsDisplayed()
        compose.onNodeWithText("Test count").performClick()
        compose.runOnIdle { assertEquals(listOf("test-count"), seen) }
    }

    /** O7: each chip is a row of More's Widgets group, its labelled value on the right; a tap opens that widget. */
    @Test
    @Config(qualifiers = "w390dp-h1500dp")
    fun moreChipRowsShowTheirValues() {
        val seen = ArrayList<String>()
        draw(sheet = ShellSheet.More, callbacks = ShellCallbacks(onChip = { seen += it }))
        // The label in --t3 before the value when it says more than the title (F52): "Tests 412 / 412".
        compose.onNodeWithText("Tests 412 / 412").assertIsDisplayed()
        compose.onNodeWithText("Build green").assertIsDisplayed()
        compose.onNodeWithText("Build status").performClick()
        compose.runOnIdle { assertEquals(listOf("build"), seen) }
    }

    @Test
    @Config(qualifiers = "w390dp-h1500dp")
    fun telegramOfflineOpensTheConnection() {
        draw(sheet = ShellSheet.More, data = FakeServices.shellData.copy(telegram = TelegramState(configured = true, connected = false)))
        compose.onNodeWithText("Telegram offline").performClick()
        compose.onNodeWithText("Connection").assertIsDisplayed()
        compose.onNodeWithText("Telegram: offline").assertIsDisplayed()
    }

    /** The connection's words, as the web's shlConnRows. */
    @Test
    fun theConnectionSaysWhatTheWebSays() {
        val d = FakeServices.shellData
        assertEquals("Connected to dev.faruhaan.com", connWords(d))
        assertEquals("Not connected to dev.faruhaan.com", connWords(d.copy(connection = Connection.Offline)))
        assertEquals("Reconnecting to dev.faruhaan.com", connWords(d.copy(connection = Connection.Reconnecting)))
        assertEquals("Telegram: @crundi_bot", telegramLine(d))
        assertEquals("Telegram: @bot", telegramLine(d.copy(telegram = TelegramState(configured = true, connected = true))))
        assertEquals("Telegram: offline", telegramLine(d.copy(telegram = TelegramState(configured = true, connected = false))))
        assertNull(telegramLine(d.copy(telegram = TelegramState(configured = false, connected = false))))
    }

    /** Where a dragged rail square lands: the nearest place, never off the ends. */
    @Test
    fun aRailSquareLandsAtTheNearestPlace() {
        assertEquals(2, railDropAt(0, 81f, 40f, 5))
        assertEquals(0, railDropAt(0, 15f, 40f, 5))
        assertEquals(4, railDropAt(1, 900f, 40f, 5))
        assertEquals(0, railDropAt(3, -900f, 40f, 5))
    }

    /** On the collapsed rail: hold and move drags a project into a new order; hold alone opens its menu. */
    @Test
    @Config(qualifiers = "w1000dp-h900dp")
    fun theRailDragsIntoANewOrder() {
        val orders = ArrayList<List<String>>()
        draw(callbacks = ShellCallbacks(onReorder = { orders += it }))
        val first = FakeServices.projects[0]
        val square = compose.onNode(hasContentDescription(projectSentence(first)), useUnmergedTree = true)
        val pitch = with(compose.density) { (DsDimens.RailItem + DsDimens.RailGap).toPx() }
        square.performTouchInput {
            down(center)
            advanceEventTime(1_000)
            moveBy(Offset(0f, pitch / 2))
            moveBy(Offset(0f, pitch * 1.5f))
            up()
        }
        compose.runOnIdle { assertEquals(listOf(FakeServices.projects.map { it.alias }.toMutableList().apply { add(2, removeAt(0)) }), orders) }
        // A hold without a move: the project's menu, and no new order.
        square.performTouchInput { down(center); advanceEventTime(1_000); up() }
        compose.onNodeWithText("Icon…").assertIsDisplayed()
        compose.runOnIdle { assertEquals(1, orders.size) }
    }

    /** From 1180 the jump search sits beside the name; the name still shows (P10), here at 1680 with two widget chips. */
    @Test
    @Config(qualifiers = "w1680dp-h900dp")
    fun theNameShowsBesideTheSearchAndTheChips() {
        draw(data = FakeServices.shellData.copy(currentProject = "dhivo-socials"))
        // The bar tries its forms before it places one: the one placed is the one on screen.
        for (t in listOf("dhivo-socials", "Jump to a panel, card or chat", "Tests", "Build")) {
            val shown = compose.onAllNodesWithText(t).fetchSemanticsNodes().any { it.layoutInfo.isPlaced && it.boundsInRoot.width > 0f }
            assertTrue("$t is on screen", shown)
        }
    }

    /** Icon… waits until the server has said what it can do (F182), then is offered or says why not. */
    @Test
    fun iconWaitsForTheServersWord() {
        val d = FakeServices.shellData
        assertEquals(IconSupport.Yes, iconSupport(d))
        assertEquals(IconSupport.Checking, iconSupport(d.copy(serverVersion = "", capabilities = emptySet())))
        assertEquals(IconSupport.No, iconSupport(d.copy(capabilities = setOf("inbox"))))
        assertEquals(IconSupport.No, iconSupport(d.copy(serverVersion = "1.20.0", capabilities = emptySet())))
    }

    /** Before the handshake, the project menu's Icon… is there but waits, saying so. */
    @Test
    fun iconSaysItIsChecking() {
        draw(sheet = ShellSheet.ProjectMenu, menuFor = "crundi", data = FakeServices.shellData.copy(serverVersion = "", capabilities = emptySet()))
        compose.onNodeWithText(ICON_CHECKING).assertIsDisplayed()
    }

    /** The phone's project sheet: a row dragged by its grip across two rows lands there, and the new order is saved (F178). */
    @Test
    @Config(qualifiers = "w390dp-h1500dp")
    fun theSheetDragsARowAcrossTwo() {
        val orders = ArrayList<List<String>>()
        draw(sheet = ShellSheet.Projects, callbacks = ShellCallbacks(onReorder = { orders += it }))
        val row = with(compose.density) { DsDimens.HRow.toPx() }
        compose.onAllNodesWithContentDescription("Drag to reorder")[0].performTouchInput {
            down(center)
            repeat(12) { moveBy(Offset(0f, row * 0.2f)) }
            up()
        }
        val want = FakeServices.projects.map { it.alias }.toMutableList().apply { add(2, removeAt(0)) }
        compose.runOnIdle { assertEquals(listOf(want), orders) }
    }

    /** The tablet's top bar folds by fit only (F246, as the web's): what fits stays, the pace word, the full labels and "Connected" included. */
    @Test
    @Config(qualifiers = "w1280dp-h900dp")
    fun at1280TheMetersSayTheirPace() {
        draw()
        assertTrue(placed("21 under"))
        assertTrue(placed("Connected"))
    }

    @Test
    @Config(qualifiers = "w1024dp-h900dp")
    fun aBarThatFitsKeepsEverything() {
        draw(data = plain)
        assertTrue(placed("21 under"))
        assertTrue(placed("5 hours"))
        assertTrue(placed("Connected"))
    }

    @Test
    @Config(qualifiers = "w1280dp-h900dp")
    fun chipsShowWhileTheyFit() {
        draw(data = plain.copy(chips = FakeServices.shellData.chips))
        assertTrue(placed("Tests"))
        assertTrue(placed("Build"))
        assertFalse(foldPlaced())
    }

    @Test
    @Config(qualifiers = "w700dp-h900dp")
    fun aNarrowBarFoldsOnlyAsFarAsItMust() {
        draw()
        // Two chips and approvals at 700: the chips fold, and the connection still ends the bar inside the window.
        assertTrue(foldPlaced())
        connectionInside()
    }

    /** A bar with only the meters and the connection on its right (no chips, no approvals). */
    private val plain = FakeServices.shellData.copy(chips = emptyList(), approvals = 0)

    /** Is some node with [text] (all of it or a part) placed, and wholly inside the window (F245)? */
    /** The chip fold ("Widgets n") is on the bar; the Widgets tab shares its word, so this goes by the fold's click label. */
    private fun foldPlaced(): Boolean =
        compose.onAllNodes(SemanticsMatcher("the chip fold") { it.config.getOrNull(SemanticsActions.OnClick)?.label == "Widgets" }, useUnmergedTree = true)
            .fetchSemanticsNodes().any { it.layoutInfo.isPlaced && it.boundsInRoot.width > 0f }

    private fun placed(text: String): Boolean {
        val root = compose.onRoot().fetchSemanticsNode().boundsInRoot
        return compose.onAllNodesWithText(text, substring = true, useUnmergedTree = true).fetchSemanticsNodes()
            .any { it.layoutInfo.isPlaced && it.boundsInRoot.width > 0f && it.boundsInRoot.left >= root.left && it.boundsInRoot.right <= root.right }
    }

    /** The connection's dot and word end the bar inside the window, whatever else the bar holds (F243). */
    private fun connectionInside() {
        val root = compose.onRoot().fetchSemanticsNode().boundsInRoot
        val conn = compose.onAllNodes(hasClickAction() and hasContentDescription("Connected", substring = true)).fetchSemanticsNodes()
            .ifEmpty { compose.onAllNodesWithText("Connected", substring = true).fetchSemanticsNodes() }
        assertTrue("the connection is there", conn.isNotEmpty())
        assertTrue("the connection lies inside the window: ${conn.map { it.boundsInRoot }} in $root", conn.any { it.boundsInRoot.right <= root.right + 0.5f && it.boundsInRoot.width > 0f })
    }

    /**
     * The top bar's fold rule (F243, the Director's, one for both clients): at every tablet width, fresh and
     * stale, with approvals and two chips, the project's name and the connection show and nothing lies past the
     * window's right edge.
     */
    private fun nothingRunsOffTheEdge(start: ShellData = FakeServices.shellData) {
        var d by mutableStateOf(start.copy(currentProject = "dhivo-socials"))
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default(d)) {
                ShellScaffold(d, Area.Workbench, true, ShellCallbacks()) { Text("content") }
            }
        }
        fun check(what: String) {
            val root = compose.onRoot().fetchSemanticsNode().boundsInRoot
            assertTrue("$what: the name shows", placed("dhivo-socials"))
            connectionInside()
            val out = compose.onAllNodes(SemanticsMatcher("anything") { true }, useUnmergedTree = true).fetchSemanticsNodes()
                .filter { it.layoutInfo.isPlaced && it.boundsInRoot.width > 0f && it.boundsInRoot.right > root.right + 0.5f }
            assertTrue("$what: past the edge: ${out.map { it.config }}", out.isEmpty())
            // The name ends before the right side starts, and its chevron shows (F248).
            val name = compose.onAllNodesWithText("dhivo-socials", useUnmergedTree = true).fetchSemanticsNodes().first { it.layoutInfo.isPlaced }.boundsInRoot
            val chevron = compose.onNodeWithTag("shl-proj-chevron", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
            assertTrue("$what: the chevron shows", chevron.width > 0f && chevron.left >= name.right - 0.5f)
            val rightSide = listOf("Widgets", "Tests", "Build", "Telegram offline").flatMap { t ->
                compose.onAllNodesWithText(t, substring = true, useUnmergedTree = true).fetchSemanticsNodes().filter { it.layoutInfo.isPlaced && it.boundsInRoot.width > 0f }
            } + compose.onAllNodesWithContentDescription("Things waiting on you", substring = true).fetchSemanticsNodes().filter { it.layoutInfo.isPlaced }
            assertTrue("$what: the right side starts after the name's chevron", rightSide.all { it.boundsInRoot.left >= chevron.right - 0.5f })
        }
        check("fresh")
        compose.runOnIdle { d = d.copy(usage = d.usage!!.copy(stale = true, error = "429")) }
        compose.waitForIdle()
        check("stale")
    }

    @Test @Config(qualifiers = "w641dp-h1000dp") fun at641NothingRunsOffTheEdge() = nothingRunsOffTheEdge()
    @Test @Config(qualifiers = "w700dp-h1000dp") fun at700NothingRunsOffTheEdge() = nothingRunsOffTheEdge()
    @Test @Config(qualifiers = "w760dp-h1000dp") fun at760NothingRunsOffTheEdge() = nothingRunsOffTheEdge()
    @Test @Config(qualifiers = "w800dp-h1280dp") fun at800NothingRunsOffTheEdge() = nothingRunsOffTheEdge()
    @Test @Config(qualifiers = "w900dp-h1000dp") fun at900NothingRunsOffTheEdge() = nothingRunsOffTheEdge()
    @Test @Config(qualifiers = "w1024dp-h800dp") fun at1024NothingRunsOffTheEdge() = nothingRunsOffTheEdge()
    /** The fullest bar there is: the Telegram pill up too, at the narrowest tablet width (F248). */
    @Test @Config(qualifiers = "w641dp-h1000dp") fun at641WithTelegramNothingRunsOffTheEdge() =
        nothingRunsOffTheEdge(FakeServices.shellData.copy(telegram = TelegramState(configured = true, connected = false)))

    /**
     * F330 (the Director's): a stale sample says "last known" in words after the meters at every tablet width, the
     * stacked pair included, with approvals and two chips; the dot is the phone's. It is placed inside the window.
     */
    private fun staleSaysLastKnown(d: ShellData = FakeServices.shellData) {
        draw(data = d.copy(usage = d.usage!!.copy(stale = true, error = "429")))
        assertTrue("last known in words", placed(STALE_WORDS))
        connectionInside()
    }
    /** At 641 the words stay beside a bar with the chips (folded into "Widgets 2"), the meters and the connection. */
    @Test @Config(qualifiers = "w641dp-h1000dp") fun at641AStaleSampleSaysLastKnown() = staleSaysLastKnown(FakeServices.shellData.copy(approvals = 0))

    /**
     * The fullest bar at 641 (two chips and approvals, a short name) has no room for the words even after every other
     * fold: only then, last of all, they become the dot (F330, "only if it truly cannot fit"). Everything else
     * has folded first: the chips into "Widgets", the pace word, the stacked pair, the connection's word.
     */
    @Test @Config(qualifiers = "w641dp-h1000dp")
    fun at641TheFullestBarFoldsTheWordsLast() {
        // A folded chip waiting for approval: the fold carries its dot (F15), the fullest the bar gets.
        val d = FakeServices.shellData
        draw(data = d.copy(usage = d.usage!!.copy(stale = true, error = "429"), chips = d.chips.map { it.copy(approve = it.id == "build") }))
        assertFalse(placed(STALE_WORDS))
        assertTrue(foldPlaced())
        assertFalse(placed("under"))
        assertFalse("the connection's word folded before", placed("Connected"))
        connectionInside()
    }
    @Test @Config(qualifiers = "w700dp-h1000dp") fun at700AStaleSampleSaysLastKnown() = staleSaysLastKnown()
    @Test @Config(qualifiers = "w760dp-h1000dp") fun at760AStaleSampleSaysLastKnown() = staleSaysLastKnown()

    /** The phone keeps the dot: no words. */
    @Test @Config(qualifiers = "w640dp-h900dp")
    fun at640AStaleSampleIsTheDot() {
        draw(data = FakeServices.shellData.copy(usage = FakeServices.shellData.usage!!.copy(stale = true, error = "429")))
        assertFalse(placed(STALE_WORDS))
    }

    /**
     * The names (F239, F247), as the web's: the choice kept for 1024 and up; under it an unsaved list over the
     * workbench, closed whenever the width crosses 1024, on a tap outside and on Back. Turning back keeps the choice.
     */
    /** Kid mode's card and "A backup is due" stand between the bars and the page, on the phone and wide: over no control. */
    @Test
    @Config(qualifiers = "w390dp-h844dp")
    fun aNoticeStandsOverNoControlOnThePhone() = noticesStandAlone()

    @Test
    @Config(qualifiers = "w1280dp-h900dp")
    fun aNoticeStandsOverNoControlWide() = noticesStandAlone()

    private fun noticesStandAlone() {
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default(FakeServices.shellData)) {
                ShellScaffold(FakeServices.shellData, Area.Workbench, true, ShellCallbacks(), notices = {
                    mv.obitech.crundi.voice.KidCard(mv.obitech.crundi.api.KidStatus(on = true))
                    mv.obitech.crundi.ui.operations.BackupDueCard()
                }) { Text("content") }
            }
        }
        fun box(t: String) = compose.onNodeWithText(t).fetchSemanticsNode().boundsInRoot
        val content = box("content")
        for (t in listOf("End kid mode", "Run now", "Skip")) assertTrue(t, box(t).bottom <= content.top)
        assertTrue(box("End kid mode").bottom <= box("Run now").top)
    }

    @Test
    @Config(qualifiers = "w1280dp-h900dp")
    fun theNamesKeepTheirChoiceAndTheOverlayClosesAcrossWidths() {
        val ctx = ApplicationProvider.getApplicationContext<Context>()
        ctx.getSharedPreferences("shell", Context.MODE_PRIVATE).edit().putBoolean("names", true).commit()
        var w by mutableIntStateOf(1280)
        var back: OnBackPressedDispatcher? = null
        compose.setContent {
            back = LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher
            val base = LocalConfiguration.current
            val conf = Configuration(base).apply { screenWidthDp = w }
            CompositionLocalProvider(LocalConfiguration provides conf, LocalAppServices provides FakeServices.default()) {
                ShellScaffold(FakeServices.shellData, Area.Workbench, true, ShellCallbacks()) { Text("content") }
            }
        }
        // 1280: the kept choice, the list in the rail's place.
        compose.onNodeWithContentDescription("Hide project names").assertExists()
        // Turned to 800: no list over the workbench, unasked.
        compose.runOnIdle { w = 800 }
        compose.onAllNodesWithContentDescription("Hide project names").assertCountEquals(0)
        // Opened there, a tap outside closes it.
        compose.onNodeWithContentDescription("Show project names").performClick()
        compose.onNodeWithContentDescription("Hide project names").assertExists()
        compose.onRoot().performTouchInput { click(Offset(width * 0.8f, height * 0.6f)) }
        compose.onAllNodesWithContentDescription("Hide project names").assertCountEquals(0)
        // Opened again, Back closes it.
        compose.onNodeWithContentDescription("Show project names").performClick()
        compose.onNodeWithContentDescription("Hide project names").assertExists()
        compose.runOnIdle { back!!.onBackPressed() }
        compose.onAllNodesWithContentDescription("Hide project names").assertCountEquals(0)
        // Back to 1280: the kept choice is still on, never overwritten under 1024.
        compose.runOnIdle { w = 1280 }
        compose.onNodeWithContentDescription("Hide project names").assertExists()
        assertTrue(ctx.getSharedPreferences("shell", Context.MODE_PRIVATE).getBoolean("names", false))
    }

    /** Under 1024 the names list lies over the workbench and goes on a tap outside or once a project is chosen (F239). */
    @Test
    @Config(qualifiers = "w900dp-h1000dp")
    fun under1024TheNamesListOverlaysAndCloses() {
        val chosen = ArrayList<String>()
        draw(callbacks = ShellCallbacks(onProject = { chosen += it }))
        compose.onNodeWithContentDescription("Show project names").performClick()
        compose.onNodeWithContentDescription("Hide project names").assertExists()
        // A project chosen from the list: the list goes.
        compose.onAllNodesWithContentDescription(projectSentence(FakeServices.projects[1]))[0].performClick()
        compose.runOnIdle { assertEquals(listOf(FakeServices.projects[1].alias), chosen) }
        compose.onAllNodesWithContentDescription("Hide project names").assertCountEquals(0)
    }

    /** More's mark (F244): a --warn dot for a folded count, --ok for Settings' update alone, and words listing them. */
    @Test
    fun moreSaysWhatItHides() {
        val d = FakeServices.shellData
        val secrets = ShellTabs.all.first { it.key == "secrets" }
        val settings = ShellTabs.all.first { it.key == "settings" }
        val files = ShellTabs.all.first { it.key == "files" }
        assertEquals(DsDotKind.Warn to "More tabs: Secrets 2; Settings, update available", moreMarks(listOf(secrets, settings), d))
        assertEquals(DsDotKind.Ok to "More tabs: Settings, update available", moreMarks(listOf(settings), d))
        assertEquals(null to "More tabs", moreMarks(listOf(files), d))
    }

    @Test
    @Config(qualifiers = "w700dp-h900dp")
    fun aNarrowTabBarsMoreCarriesTheFoldedMarks() {
        draw()
        compose.onNodeWithContentDescription("More tabs", substring = true).assertExists()
        assertTrue(compose.onAllNodesWithContentDescription("update available", substring = true).fetchSemanticsNodes().isNotEmpty())
    }

    /** The sheet's drag still follows the finger after the list has changed under it (F178 reopened). */
    @Test
    @Config(qualifiers = "w390dp-h1500dp")
    fun theSheetDragsAgainAfterTheListChanges() {
        val orders = ArrayList<List<String>>()
        var d by mutableStateOf(FakeServices.shellData)
        compose.setContent {
            CompositionLocalProvider(LocalAppServices provides FakeServices.default(d)) {
                ShellScaffold(d, Area.Workbench, true, ShellCallbacks(onReorder = { orders += it }), startSheet = ShellSheet.Projects) { Text("content") }
            }
        }
        val row = with(compose.density) { DsDimens.HRow.toPx() }
        fun dragFirstDownTwo() = compose.onAllNodesWithContentDescription("Drag to reorder")[0].performTouchInput {
            down(center)
            repeat(12) { moveBy(Offset(0f, row * 0.2f)) }
            up()
        }
        dragFirstDownTwo()
        val first = FakeServices.projects.map { it.alias }.toMutableList().apply { add(2, removeAt(0)) }
        compose.runOnIdle { assertEquals(listOf(first), orders) }
        // The server sends the new order back (a new list): the next drag works on it.
        compose.runOnIdle { d = d.copy(projects = first.map { a -> FakeServices.projects.first { it.alias == a } }) }
        compose.waitForIdle()
        dragFirstDownTwo()
        val second = first.toMutableList().apply { add(2, removeAt(0)) }
        compose.runOnIdle { assertEquals(listOf(first, second), orders) }
    }
}
