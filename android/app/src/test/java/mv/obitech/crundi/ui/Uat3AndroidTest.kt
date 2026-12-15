package mv.obitech.crundi.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import mv.obitech.crundi.api.AccountUsage
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.model.AgentState
import mv.obitech.crundi.api.model.ChatPlan
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.Usage
import mv.obitech.crundi.screens.FakeApi
import mv.obitech.crundi.screens.FakeServices
import mv.obitech.crundi.ui.chats.ASIDE_TITLE
import mv.obitech.crundi.ui.chats.AsideSheet
import mv.obitech.crundi.ui.chats.ChatActions
import mv.obitech.crundi.ui.chats.ChatScreen
import mv.obitech.crundi.ui.chats.ChatSheet
import mv.obitech.crundi.ui.chats.ChatUi
import mv.obitech.crundi.ui.chats.chatMenuRows
import mv.obitech.crundi.ui.ds.DS_SHEET_GRAB
import mv.obitech.crundi.ui.ds.DsJumpGroup
import mv.obitech.crundi.ui.ds.DsJumpItem
import mv.obitech.crundi.ui.ds.DsJumpList
import mv.obitech.crundi.ui.ds.DsPlanStatus
import mv.obitech.crundi.ui.nav.DeepLinks
import mv.obitech.crundi.ui.nav.Navigator
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.UsageEvents
import mv.obitech.crundi.ui.operations.UsageSheetBody
import mv.obitech.crundi.ui.operations.UsageState
import mv.obitech.crundi.ui.operations.usagePlanWords
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.shell.ProjectIconSheet
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.LAST_USED
import mv.obitech.crundi.ui.workbench.LaunchMode
import mv.obitech.crundi.ui.workbench.PaneActions
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneSheetRows
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.TerminalLauncher
import mv.obitech.crundi.ui.workbench.WorkbenchController
import mv.obitech.crundi.ui.workbench.WorkbenchStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * UAT round 3 on Android, held by assertions rather than pictures alone (F328): the Icon… sheet's Done closes it
 * (F281); Empty shell at least 190 and centred (F297); Ask on the side's card has no grab, its field is at least
 * S6 x 3 (F302) and it sits over the whole window from a narrow pane (F324); the jump list's titles start on one
 * line (F288); the launcher's last-used mark (F325); "Planning" where no pill is drawn, and the pill in the
 * bubble's header wider than a phone (F334); a link to Usage opens the meters sheet (F342); the spend's amount
 * in mono figures and the key line with no full stop (F338, F341); the plan and Retry in the sheet (F344).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class Uat3AndroidTest {
    @get:Rule val compose = createComposeRule()

    private fun px(dp: Dp) = with(compose.density) { dp.toPx() }
    private val noChat = object : ChatActions {}

    private fun inApp(content: @Composable () -> Unit) = compose.setContent {
        CrundiTheme { CompositionLocalProvider(LocalAppServices provides FakeServices.default()) { content() } }
    }

    // ─── F281: Done ───

    @Test fun doneClosesTheIconSheet() {
        var open by mutableStateOf(true)
        var closed = 0
        inApp { if (open) ProjectIconSheet(ProjectSummary("atlas", "Atlas"), supported = true) { closed++; open = false } }
        compose.onNode(hasText("Done") and hasClickAction()).performClick()
        compose.waitForIdle()
        assertEquals(1, closed)
        compose.onAllNodesWithText("Done").assertCountEquals(0)
    }

    @Test @Config(qualifiers = "w1000dp-h800dp")
    fun doneClosesTheIconDialogOnATablet() {
        var open by mutableStateOf(true)
        inApp { if (open) ProjectIconSheet(ProjectSummary("atlas", "Atlas"), supported = true) { open = false } }
        compose.onNode(hasText("Done") and hasClickAction()).performClick()
        compose.waitForIdle()
        assertFalse(open)
    }

    // ─── F297: Empty shell ───

    @Test fun emptyShellIsAtLeast190AndCentred() {
        inApp { DsTheme { TerminalLauncher({}) } }
        val root = compose.onRoot().fetchSemanticsNode().boundsInRoot
        val b = compose.onNode(hasText("Empty shell") and hasClickAction()).fetchSemanticsNode().boundsInRoot
        assertTrue("at least 190: ${b.width}", b.width >= px(190.dp) - 0.5f)
        // At its own width, not the 300 row's.
        assertTrue("not the row's width: ${b.width}", b.width < px(300.dp))
        assertEquals("centred in the launcher", (root.left + root.right) / 2, (b.left + b.right) / 2, 1f)
    }

    // ─── F325: the last-used mark ───

    @Test fun theLauncherMarksTheLastUsedMode() {
        inApp { DsTheme { TerminalLauncher({}, last = LaunchMode.Chat) } }
        fun said(label: String) = compose.onNode(hasText(label) and hasClickAction()).fetchSemanticsNode().config.getOrNull(SemanticsProperties.StateDescription)
        assertEquals(LAST_USED, said("UI mode"))
        assertNull(said("Terminal"))
        assertNull(said("Empty shell"))
    }

    @Test fun theLastModeIsKeptPerProjectAndAShellIsNotOne() {
        val store = WorkbenchStore.memory()
        assertNull(store.lastMode("crundi"))
        store.setLastMode("crundi", LaunchMode.TerminalSkip)
        store.setLastMode("crundi", LaunchMode.Shell)
        assertEquals(LaunchMode.TerminalSkip, store.lastMode("crundi"))
        assertNull(store.lastMode("atlas"))
        // A new controller for the project starts from it.
        val c = WorkbenchController("crundi", store, null, CoroutineScope(Dispatchers.Unconfined), Host.None)
        assertEquals(LaunchMode.TerminalSkip, c.lastMode)
    }

    // ─── F302, F324: Ask on the side ───

    private fun aside() = inApp { Box(Modifier.width(300.dp)) { AsideSheet(ChatSheet.Aside(), noChat) {} } }

    @Test fun onAPhoneTheAskSheetHasItsGrabAndATallField() {
        aside()
        compose.onAllNodesWithTag(DS_SHEET_GRAB, useUnmergedTree = true).assertCountEquals(1)
        compose.onNodeWithText(ASIDE_TITLE).fetchSemanticsNode()
        val field = compose.onNode(hasSetTextAction()).fetchSemanticsNode().boundsInRoot
        assertTrue("at least S6 x 3: ${field.height}", field.height >= px(DsDimens.S6 * 3) - 0.5f)
    }

    @Test @Config(qualifiers = "w1000dp-h800dp")
    fun widerItIsACardWithNoGrabOverTheWholeWindow() {
        // Asked from a pane 300 wide, as a tablet's workbench pane: the card is the window's, 520 wide, not the pane's.
        aside()
        compose.onAllNodesWithTag(DS_SHEET_GRAB, useUnmergedTree = true).assertCountEquals(0)
        val field = compose.onNode(hasSetTextAction()).fetchSemanticsNode().boundsInRoot
        assertTrue("wider than the pane: ${field.width}", field.width > px(400.dp))
        assertTrue("at least S6 x 3: ${field.height}", field.height >= px(DsDimens.S6 * 3) - 0.5f)
    }

    // ─── F288: the jump list's titles ───

    @Test fun everyJumpTitleStartsOnOneLine() {
        val groups = listOf(
            DsJumpGroup("Projects", listOf(DsJumpItem("project:atlas", "folder", "Atlas", letters = "AT"))),
            DsJumpGroup("Tabs", listOf(DsJumpItem("tab:kanban", "kanban", "Kanban"), DsJumpItem("tab:git", "git-branch", "Git"))),
        )
        inApp { DsTheme { DsJumpList(groups, onGo = {}, onDismiss = {}) } }
        val lefts = listOf("Atlas", "Kanban", "Git").map { compose.onNodeWithText(it, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.left }
        assertEquals(1, lefts.map { Math.round(it) }.distinct().size)
    }

    // ─── F334: "Planning" where no pill is drawn ───

    private val planningUi = ChatUi(ChatState("c1", loaded = true, permissionMode = "plan"))

    @Test fun theChatsSheetStartsWithPlanningOnlyWhereThereIsNoPill() {
        val rows = chatMenuRows(planningUi, noChat)
        assertTrue(rows.first().info)
        assertEquals(DsPlanStatus.Planning.said, rows.first().label)
        assertFalse(chatMenuRows(planningUi, noChat, pillShown = true).any { it.info })
        // A plan to read is its row, not a line.
        val proposed = planningUi.copy(chat = planningUi.chat.copy(plan = ChatPlan("Step 1", status = "proposed")))
        assertFalse(chatMenuRows(proposed, noChat).any { it.info })
        assertEquals("Show the plan", chatMenuRows(proposed, noChat).first().label)
    }

    @Test fun thePhonesPaneSheetStartsWithPlanning() {
        val v = PaneView("t:c1", PaneKind.Chat, "Plan it", AgentState.Idle, pane = Pane("c1", "crundi", "Plan it", status = "running", permissionMode = "plan"))
        inApp { DsTheme { Column { PaneSheetRows(v, PaneActions.None) } } }
        val info = compose.onNodeWithText(DsPlanStatus.Planning.said, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val first = compose.onNodeWithText("Text size", substring = true, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        assertTrue("the line comes first", info.bottom <= first.top)
    }

    private val bubble = object : Host { override val isBubble = true }
    private fun bubbleChat() {
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalAppServices provides FakeServices.default(), LocalHost provides bubble) {
                    Box(Modifier.fillMaxSize()) { ChatScreen(planningUi.copy(isBubble = true), noChat) }
                }
            }
        }
        repeat(5) { compose.mainClock.advanceTimeByFrame() }
    }
    private fun pills() = compose.onAllNodes(hasContentDescription(DsPlanStatus.Planning.said), useUnmergedTree = true).fetchSemanticsNodes().size

    @Test fun aPhonesBubbleDrawsNoPill() {
        bubbleChat()
        assertEquals(0, pills())
    }

    @Test @Config(qualifiers = "w1000dp-h800dp")
    fun widerTheBubbleDrawsThePill() {
        bubbleChat()
        assertEquals(1, pills())
    }

    // ─── F342: one usage view ───

    @Test fun aLinkToUsageOpensTheMetersSheet() {
        var opened = 0
        val nav = Navigator(null) { opened++ }
        assertEquals(Area.Usage.key, DeepLinks.route("/?tab=usage"))
        nav.to(DeepLinks.route("/?tab=usage")!!)
        nav.area(Area.Usage)
        assertEquals(2, opened)
        // Any other route is not the sheet.
        nav.to("services")
        assertEquals(2, opened)
    }

    // ─── F338, F341: the voice spend ───

    @Test fun theSpendAmountIsAFigureAndTheKeyLineHasNoFullStop() {
        val state = UsageState(Load.Ready(null), Load.Ready(emptyList()), api = VoiceSettings(), account = AccountUsage(needsKey = true))
        inApp { DsTheme { UsageSheetBody(state, UsageEvents()) } }
        compose.onNodeWithText("To see the whole account as Anthropic reports it, add an Admin API key in Settings, Voice assistant").fetchSemanticsNode()
        compose.onAllNodesWithText("Voice assistant.", substring = true).assertCountEquals(0)
        val amount = compose.onAllNodesWithText("\$0.00 of \$50.00").fetchSemanticsNodes().first()
        val layout = ArrayList<TextLayoutResult>()
        amount.config[SemanticsActions.GetTextLayoutResult].action!!(layout)
        val style = layout.first().layoutInput.style
        assertEquals(DsType.Mono, style.fontFamily)
        assertEquals(DsType.Tabular, style.fontFeatureSettings)
        assertEquals(13f, style.fontSize.value, 0f)
        assertEquals(DsColors.T2, style.color)
    }

    // ─── F344: the plan, and Retry ───

    @Test fun theSheetSaysThePlan() {
        assertEquals("Max plan", usagePlanWords("max"))
        assertEquals("Pro plan", usagePlanWords(" pro "))
        assertNull(usagePlanWords(null))
        assertNull(usagePlanWords(""))
        val usage: Usage = FakeApi.model("usage")
        inApp { DsTheme { UsageSheetBody(UsageState(Load.Ready(usage), Load.Ready(emptyList())), UsageEvents()) } }
        compose.onNodeWithText("Max plan").fetchSemanticsNode()
    }

    @Test fun aFailedLoadOffersRetry() {
        var refreshed = 0
        inApp { DsTheme { UsageSheetBody(UsageState(Load.Failed("Usage API returned 429"), Load.Ready(emptyList())), UsageEvents(onRefresh = { refreshed++ })) } }
        compose.onNodeWithText("Usage unavailable: Usage API returned 429").fetchSemanticsNode()
        compose.onNode(hasText("Retry") and hasClickAction()).performClick()
        assertEquals(1, refreshed)
    }
}
