package mv.obitech.crundi.ui

import android.graphics.Bitmap
import android.graphics.Canvas
import android.provider.Settings
import android.view.WindowManager
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.Interaction
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.PressInteraction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.InputMode
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollDispatcher
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.InputModeManager
import androidx.compose.ui.platform.LocalInputModeManager
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.height
import androidx.compose.ui.unit.width
import androidx.compose.ui.unit.dp
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasNoClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.isSelectable
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotFocused
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performMouseInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.requestFocus
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCard
import mv.obitech.crundi.ui.ds.DsCardBody
import mv.obitech.crundi.ui.ds.DsCardMeta
import mv.obitech.crundi.ui.ds.DsCardTitle
import mv.obitech.crundi.ui.ds.DsComposerField
import mv.obitech.crundi.ui.ds.DsCountBadge
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeycap
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.ds.DsMenuValue
import mv.obitech.crundi.ui.ds.DsRow
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelectPill
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSplitButton
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.DsTab
import mv.obitech.crundi.ui.ds.DsTabs
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.dsSheetScrimAlpha
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import kotlin.math.abs
import kotlin.math.roundToInt
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * What the shared components do, as a finger and a screen reader meet them:
 * a press reaches the screen, a disabled or busy control takes none, the
 * floating menu and sheet really open, act and close, and each control says
 * what it is. How they look is in the ds-* pictures (DsScreens).
 */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class DsComponentsTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun aButtonPressesAndABusyOrDisabledOneDoesNot() {
        var pressed = 0
        compose.setContent {
            DsTheme {
                Column {
                    DsButton("Save", { pressed++ })
                    DsButton("Resuming…", { pressed += 100 }, busy = true)
                    DsButton("Delete", { pressed += 100 }, enabled = false)
                }
            }
        }
        compose.onNodeWithText("Save").assertHasClickAction().assertIsEnabled().performClick()
        compose.onNodeWithText("Resuming…").assertIsNotEnabled().performClick()
        compose.onNodeWithText("Delete").assertIsNotEnabled().performClick()
        compose.runOnIdle { assertEquals(1, pressed) }
    }

    @Test
    fun anIconButtonSaysWhatItDoesAndTheSplitButtonHasTwoHalves() {
        val seen = ArrayList<String>()
        compose.setContent {
            DsTheme {
                Column {
                    DsIconButton("key", "Secrets", { seen += "secrets" }, count = 2)
                    DsIconButton("pin", "Pin", { seen += "pin" }, on = true)
                    DsIconButton("volume-x", "Mute", { seen += "mute" }, on = false)
                    DsSplitButton("arrow-up", "Send", { seen += "send" }, "Send options", { seen += "options" })
                    DsSplitButton("arrow-up", "Send later", { seen += "no" }, "Later options", { seen += "later" }, mainEnabled = false)
                }
            }
        }
        compose.onNodeWithContentDescription("Secrets").assertHasClickAction().performClick()
        compose.onNodeWithText("2", useUnmergedTree = true).assertExists()
        // A toggle says its state both ways; a plain icon button says none.
        compose.onNodeWithContentDescription("Pin").assertIsOn().performClick()
        compose.onNodeWithContentDescription("Mute").assertIsOff().performClick()
        compose.onNodeWithContentDescription("Send").performClick()
        compose.onNodeWithContentDescription("Send options").performClick()
        compose.onNodeWithContentDescription("Send later").assertIsNotEnabled().performClick()
        compose.onNodeWithContentDescription("Later options").assertIsEnabled().performClick()
        compose.runOnIdle { assertEquals(listOf("secrets", "pin", "mute", "send", "options", "later"), seen) }
    }

    @Test
    fun aSegmentedControlAndTabsReportTheChoiceAndTheScreenOwnsIt() {
        compose.setContent {
            DsTheme {
                var view by remember { mutableIntStateOf(0) }
                var tab by remember { mutableStateOf("Chats") }
                Column {
                    DsSegmented(listOf("Day", "Week", "Month"), view, { view = it })
                    DsTabs { for (t in listOf("Chats", "Board")) DsTab(t, tab == t, { tab = t }) }
                }
            }
        }
        compose.onNodeWithText("Day").assertIsSelected()
        compose.onNodeWithText("Week").assertIsNotSelected().performClick()
        compose.onNodeWithText("Week").assertIsSelected()
        compose.onNodeWithText("Day").assertIsNotSelected()
        compose.onNodeWithText("Chats").assertIsSelected()
        compose.onNodeWithText("Board").performClick().assertIsSelected()
        compose.onNodeWithText("Chats").assertIsNotSelected()
    }

    @Test
    fun aSwitchTurnsAndADisabledOneStays() {
        compose.setContent {
            DsTheme {
                var on by remember { mutableStateOf(false) }
                Column {
                    DsSwitch(on, { on = it }, "Notifications")
                    DsSwitch(true, {}, "Hey Cru", enabled = false)
                }
            }
        }
        compose.onNodeWithContentDescription("Notifications").assertIsOff().performClick()
        compose.onNodeWithContentDescription("Notifications").assertIsOn()
        compose.onNodeWithContentDescription("Hey Cru").assertIsOn().assertIsNotEnabled()
    }

    @Test
    fun theMenuOpensByItsControlActsAndCloses() {
        val picked = ArrayList<String>()
        compose.setContent {
            DsTheme {
                var open by remember { mutableStateOf(false) }
                Box {
                    DsSelectPill("Manual", { open = true }, open = open)
                    DsMenu(open, { open = false }, title = "Permission mode", description = "What Claude may do without asking") {
                        DsMenuItem("Manual", { picked += "manual"; open = false }, selected = true)
                        DsMenuItem("Plan", { picked += "plan"; open = false }, description = "Claude works out a plan first", selected = false)
                        DsMenuItem("Bypass", { picked += "bypass" }, description = "Not allowed on this server", selected = false, unavailable = true)
                    }
                }
            }
        }
        compose.onNodeWithText("Plan").assertDoesNotExist()
        compose.onNodeWithText("Manual").performClick()
        compose.onNodeWithText("Permission mode").assertIsDisplayed()
        compose.onNodeWithText("What Claude may do without asking").assertIsDisplayed()
        // The pill and its chosen item say the same: the item is the one of the two that can be selected.
        compose.onNode(hasText("Manual") and isSelectable()).assertIsSelected()
        // A choice that cannot be made is there, says why, and does nothing.
        compose.onNodeWithText("Not allowed on this server", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText("Bypass").assertIsNotEnabled().performClick()
        compose.onNodeWithText("Permission mode").assertIsDisplayed()
        compose.onNodeWithText("Plan").assertIsNotSelected().performClick()
        compose.onNodeWithText("Plan").assertDoesNotExist()
        compose.runOnIdle { assertEquals(listOf("plan"), picked) }
    }

    @Test
    fun theSheetOpensOverItsScrimActsAndClosesFromTheScrim() {
        val done = ArrayList<String>()
        compose.setContent {
            DsTheme {
                var open by remember { mutableStateOf(false) }
                Column {
                    DsIconButton("more", "More", { open = true }, open = open)
                    if (open) DsBottomSheet({ open = false; done += "closed" }, title = "Release notes") {
                        DsSheetRow("pencil", "Rename", { done += "rename"; open = false })
                        DsSheetRow("archive", "Archive", { done += "archive" }, enabled = false)
                        DsSheetRow("trash", "Delete", { done += "delete"; open = false }, danger = true)
                    }
                }
            }
        }
        compose.onNodeWithText("Rename").assertDoesNotExist()
        compose.onNodeWithContentDescription("More").performClick()
        compose.onNodeWithText("Release notes").assertIsDisplayed()
        compose.onNodeWithText("Delete").assertIsDisplayed().assertHasClickAction()
        compose.onNodeWithText("Archive").assertIsNotEnabled().performClick()
        compose.onNodeWithText("Rename").performClick()
        compose.onNodeWithText("Rename").assertDoesNotExist()
        // Open again and leave by the scrim, as a screen reader does.
        compose.onNodeWithContentDescription("More").performClick()
        compose.onNodeWithContentDescription("Close").performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithText("Rename").assertDoesNotExist()
        compose.runOnIdle { assertEquals(listOf("rename", "closed"), done) }
    }

    @Test
    fun aFieldTakesTextAndCardsRowsAndKeycapsPressOnlyWhenTheyAreControls() {
        val seen = ArrayList<String>()
        compose.setContent {
            DsTheme {
                var name by remember { mutableStateOf("") }
                Column {
                    DsTextField(name, { name = it; seen += it }, placeholder = "Name this chat")
                    DsCard(onClick = { seen += "card" }) { DsCardTitle("Tokens") }
                    DsCard { DsCardTitle("Just a card") }
                    DsRow("Nightly backup", value = "02:00", onClick = { seen += "row" })
                    DsRow("Just a row")
                    DsKeycap("Enter", onClick = { seen += "key" })
                    DsKeycap("Ctrl K")
                    DsCountBadge(0)
                    DsCountBadge(3)
                }
            }
        }
        compose.onNodeWithText("Name this chat").assertIsDisplayed()
        compose.onNode(hasSetTextAction()).performTextInput("Notes")
        compose.onNodeWithText("Tokens").performClick()
        compose.onNodeWithText("Nightly backup").performClick()
        compose.onNodeWithText("Enter").performClick()
        // Not controls: nothing to press.
        compose.onNodeWithText("Just a card").assert(hasNoClickAction())
        compose.onNodeWithText("Just a row").assert(hasNoClickAction())
        compose.onNodeWithText("Ctrl K").assert(hasNoClickAction())
        // The count shows from 1 up; at 0 there is nothing.
        compose.onNodeWithText("3").assertIsDisplayed()
        compose.onNodeWithText("0").assertDoesNotExist()
        compose.runOnIdle { assertEquals(listOf("Notes", "card", "row", "key"), seen) }
    }

    /** A disabled composer disables everything in it, its tools row included; a live one's tools work. */
    @Test
    fun aDisabledComposerTakesNoTouchInItsToolsRow() {
        val seen = ArrayList<String>()
        compose.setContent {
            DsTheme {
                Column {
                    DsComposerField("", {}, placeholder = "Message Claude", enabled = false) {
                        DsIconButton("mic", "Voice", { seen += "voice" })
                        DsSelectPill("Opus 5.5", { seen += "model" })
                        DsSplitButton("arrow-up", "Send", { seen += "send" }, "Send options", { seen += "options" })
                    }
                    DsComposerField("", {}, placeholder = "Ask again") { DsIconButton("paperclip", "Attach", { seen += "attach" }) }
                }
            }
        }
        // Disabled for a screen reader and a keyboard too: it is announced as disabled, and an action
        // sent straight to it does nothing.
        compose.onNodeWithContentDescription("Voice").assertIsNotEnabled().performClick()
        compose.onNodeWithContentDescription("Voice").performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithText("Opus 5.5").assertIsNotEnabled().performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithContentDescription("Send").assertIsNotEnabled().performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithContentDescription("Attach").assertIsEnabled().performClick()
        compose.onNodeWithContentDescription("Attach").performSemanticsAction(SemanticsActions.OnClick)
        compose.runOnIdle { assertEquals(listOf("attach", "attach"), seen) }
    }

    /** A disabled field disables the tool at its end, which is not told; a live field's tool works. */
    @Test
    fun aDisabledFieldDisablesTheToolAtItsEnd() {
        val seen = ArrayList<String>()
        compose.setContent {
            DsTheme {
                Column {
                    DsTextField("restart", {}, enabled = false) { DsIconButton("x", "Clear", { seen += "clear" }, row = true) }
                    DsTextField("restart", {}) { DsIconButton("x", "Clear the other", { seen += "other" }, row = true) }
                }
            }
        }
        compose.onNodeWithContentDescription("Clear").assertIsNotEnabled().performClick()
        compose.onNodeWithContentDescription("Clear").performSemanticsAction(SemanticsActions.OnClick)
        compose.onNodeWithContentDescription("Clear the other").assertIsEnabled().performClick()
        compose.runOnIdle { assertEquals(listOf("other"), seen) }
    }

    /**
     * A disabled field is at 40% once, its tool with it: the x is --t3 at 40%
     * over the page (#33353A), whether or not the tool is also told it is
     * disabled. Dimmed twice it was #1F2124. A disabled tool in a live field
     * is still dimmed, once, over the field's own fill.
     */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun aDisabledFieldsToolIsDimmedOnce() {
        compose.setContent {
            CompositionLocalProvider(LocalInspectionMode provides true) {
                DsTheme {
                    Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        DsTextField("", {}, placeholder = "Search cards by title", enabled = false) { DsIconButton("x", "Clear", {}, Modifier.testTag("not-told"), row = true) }
                        DsTextField("", {}, placeholder = "Search cards by title", enabled = false) { DsIconButton("x", "Clear", {}, Modifier.testTag("told"), row = true, enabled = false) }
                        DsTextField("", {}, placeholder = "Search cards by title") { DsIconButton("x", "Clear", {}, Modifier.testTag("in-a-live-field"), row = true, enabled = false) }
                    }
                }
            }
        }
        compose.waitForIdle()
        val view = (compose.onNodeWithTag("told", useUnmergedTree = true).fetchSemanticsNode().root as ViewRootForTest).view
        val density = view.resources.displayMetrics.density
        val picture = compose.runOnUiThread<Bitmap> { Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) } }
        // The x's own colour: the lightest pixel inside the tool (where its two strokes cross, the stroke covers whole pixels).
        fun ink(tag: String): Int {
            val b = box(tag)
            var best = 0
            var light = -1
            for (y in (b.top.value * density).toInt() until (b.bottom.value * density).toInt()) for (x in (b.left.value * density).toInt() until (b.right.value * density).toInt()) {
                val p = picture.getPixel(x, y)
                val sum = (p shr 16 and 0xFF) + (p shr 8 and 0xFF) + (p and 0xFF)
                if (sum > light) { light = sum; best = p }
            }
            return best
        }
        // `top` at `alpha` over `under`, each channel 0 to 255.
        fun over(top: Color, alpha: Float, under: Color) = listOf(top.red to under.red, top.green to under.green, top.blue to under.blue).map { (t, u) -> (alpha * t + (1 - alpha) * u) * 255 }
        fun same(what: String, want: List<Float>, got: Int) {
            val was = listOf(got shr 16 and 0xFF, got shr 8 and 0xFF, got and 0xFF)
            assertTrue("$what: wanted ${want.map { it.roundToInt() }}, was $was", want.zip(was).all { (w, g) -> abs(w - g) <= 2f })
        }
        val once = over(DsColors.T3, DsDimens.DisabledAlpha, DsColors.Bg0)
        assertEquals("--t3 at 40% over the page is #33353A", listOf(0x33, 0x35, 0x3A), once.map { it.roundToInt() })
        same("the x of a disabled field, the tool not told", once, ink("not-told"))
        same("the x of a disabled field, the tool told it is disabled as well", once, ink("told"))
        same("the x of a disabled tool in a live field", over(DsColors.T3, DsDimens.DisabledAlpha, DsColors.Bg2), ink("in-a-live-field"))
    }

    /** A disabled control does nothing however it is reached, each kind of control. */
    @Test
    fun aDisabledControlIgnoresAnActionSentStraightToIt() {
        val seen = ArrayList<String>()
        compose.setContent {
            DsTheme {
                Column {
                    DsButton("Save", { seen += "button" }, enabled = false)
                    DsIconButton("pin", "Pin", { seen += "toggle" }, on = false, enabled = false)
                    DsSelectPill("Model", { seen += "pill" }, enabled = false)
                    DsTabs { DsTab("Board", false, { seen += "tab" }, enabled = false) }
                    DsSegmented(listOf("Day", "Week"), 0, { seen += "segment" }, enabled = false)
                    DsKeycap("Enter", onClick = { seen += "key" }, enabled = false)
                    DsSwitch(false, { seen += "switch" }, "Notifications", enabled = false)
                    DsCard(onClick = { seen += "card" }, enabled = false) { DsCardTitle("Tokens") }
                    DsRow("Nightly backup", onClick = { seen += "row" }, enabled = false)
                    DsSheetRow("bell", "Hey Cru", { seen += "sheet switch" }, checked = false, enabled = false)
                    DsSheetRow("pencil", "Rename", { seen += "sheet row" }, enabled = false)
                }
            }
        }
        for (text in listOf("Save", "Model", "Board", "Week", "Enter", "Tokens", "Nightly backup", "Hey Cru", "Rename")) {
            compose.onNodeWithText(text).assertIsNotEnabled().performSemanticsAction(SemanticsActions.OnClick)
            compose.onNodeWithText(text).performClick()
        }
        for (label in listOf("Pin", "Notifications")) {
            compose.onNodeWithContentDescription(label).assertIsNotEnabled().performSemanticsAction(SemanticsActions.OnClick)
            compose.onNodeWithContentDescription(label).performClick()
        }
        compose.runOnIdle { assertEquals(emptyList<String>(), seen) }
    }

    /** A sheet row that is a switch says on or off itself, and a touch anywhere on it flips it. */
    @Test
    fun aSheetRowWithASwitchSaysOnAndOff() {
        compose.setContent {
            DsTheme {
                var notify by remember { mutableStateOf(true) }
                var wake by remember { mutableStateOf(false) }
                Column {
                    DsSheetRow("bell", "Notifications", { notify = !notify }, checked = notify)
                    DsSheetRow("mic", "Hey Cru", { wake = !wake }, checked = wake)
                    DsSheetRow("pencil", "Rename", {})
                }
            }
        }
        compose.onNodeWithText("Notifications").assertIsOn().performClick()
        compose.onNodeWithText("Notifications").assertIsOff()
        compose.onNodeWithText("Hey Cru").assertIsOff().performClick()
        compose.onNodeWithText("Hey Cru").assertIsOn()
        // The switch drawn at the row's end is not a second control: one node says the state.
        compose.onAllNodes(isToggleable()).assertCountEquals(2)
        compose.onNodeWithText("Rename").assertHasClickAction()
    }

    /** Opened by a finger, a menu gives nothing the focus, the unavailable item included. */
    @Test
    fun aMenuOpenedByTouchFocusesNothing() {
        compose.setContent {
            DsTheme {
                var open by remember { mutableStateOf(false) }
                Box {
                    DsSelectPill("Manual", { open = true }, open = open)
                    DsMenu(open, { open = false }) {
                        DsMenuItem("Manual", {}, selected = true)
                        DsMenuItem("Bypass checks", {}, description = "This server cannot switch to it in a running chat", selected = false, unavailable = true)
                        DsMenuItem("Plan", {}, selected = false)
                    }
                }
            }
        }
        compose.onNodeWithText("Manual").performClick()
        compose.onNodeWithText("Plan").assertIsDisplayed()
        compose.onNodeWithText("Bypass checks").assertIsNotFocused()
        compose.onAllNodes(isFocused()).assertCountEquals(0)
    }

    /** An unavailable item takes focus from a keyboard, so its reason can be read, and never from a touch. */
    @Test
    fun anUnavailableItemTakesFocusFromAKeyboardOnly() {
        var mode by mutableStateOf(InputMode.Touch)
        val input = object : InputModeManager {
            override val inputMode: InputMode get() = mode
            override fun requestInputMode(inputMode: InputMode): Boolean = false
        }
        val focus = FocusRequester()
        compose.setContent {
            DsTheme {
                CompositionLocalProvider(LocalInputModeManager provides input) {
                    DsMenuPanel {
                        DsMenuItem("Bypass checks", {}, Modifier.focusRequester(focus), description = "This server cannot switch to it in a running chat", unavailable = true)
                    }
                }
            }
        }
        compose.runOnIdle { focus.requestFocus() }
        compose.onNodeWithText("Bypass checks").assertIsNotFocused()
        compose.runOnIdle { mode = InputMode.Keyboard }
        compose.runOnIdle { focus.requestFocus() }
        compose.onNodeWithText("Bypass checks").assertIsFocused().assertIsNotEnabled()
    }

    /** `still` draws it as a preview or a screenshot does, which is one of the two ways motion is still. */
    private fun sheetToDrag(still: Boolean = false, closed: () -> Unit) = compose.setContent {
        CompositionLocalProvider(LocalInspectionMode provides still) {
            DsTheme {
                var open by remember { mutableStateOf(true) }
                if (open) DsBottomSheet({ open = false; closed() }, title = "Release notes") {
                    DsSheetRow("pencil", "Rename", {})
                    DsSheetRow("copy", "Duplicate", {})
                    DsSheetRow("trash", "Delete", {}, danger = true)
                }
            }
        }
    }

    @Test
    fun aSheetIsDraggedDownToCloseFromARow() {
        var closed = 0
        sheetToDrag { closed++ }
        compose.onNodeWithText("Rename").performTouchInput { swipe(center, center + Offset(0f, 700f), durationMillis = 400) }
        compose.onNodeWithText("Rename").assertDoesNotExist()
        compose.runOnIdle { assertEquals(1, closed) }
    }

    @Test
    fun aSheetIsDraggedDownToCloseFromItsTitle() {
        var closed = 0
        sheetToDrag { closed++ }
        compose.onNodeWithText("Release notes").performTouchInput { swipe(center, center + Offset(0f, 700f), durationMillis = 400) }
        compose.onNodeWithText("Rename").assertDoesNotExist()
        compose.runOnIdle { assertEquals(1, closed) }
    }

    @Test
    fun aShortSlowDragLeavesTheSheetOpen() {
        var closed = 0
        sheetToDrag { closed++ }
        compose.onNodeWithText("Duplicate").performTouchInput { swipe(center, center + Offset(0f, 30f), durationMillis = 800) }
        compose.onNodeWithText("Release notes").performTouchInput { swipe(center, center + Offset(0f, 30f), durationMillis = 800) }
        compose.onNodeWithText("Rename").assertIsDisplayed()
        compose.runOnIdle { assertEquals(0, closed) }
    }

    /** Thrown back up fast, a sheet that had been dragged far down stays open: the release says which way it goes. */
    @Test
    fun aSheetThrownBackUpStaysOpen() {
        var closed = 0
        sheetToDrag { closed++ }
        val top = { compose.onNodeWithText("Rename").fetchSemanticsNode().positionInRoot.y }
        val rest = top()
        for (from in listOf("Rename", "Release notes")) {
            compose.onNodeWithText(from).performTouchInput {
                down(center)
                repeat(12) { moveBy(Offset(0f, 50f), delayMillis = 16) }   // 600 down, well past where it closes
                repeat(4) { moveBy(Offset(0f, -40f), delayMillis = 8) }    // 160 back up, fast
                up()
            }
            compose.waitForIdle()
            compose.onNodeWithText("Rename").assertIsDisplayed()
            assertEquals("back where it was after a throw from $from", rest, top(), 0.5f)
        }
        compose.runOnIdle { assertEquals(0, closed) }
    }

    /**
     * A finger takes the sheet by its title 139 down, which moves it 123 (the first 16 are the slop):
     * past where it closes (80 dp, and a dp is a pixel on this test's screen) but not off the screen,
     * which is 470 high with the sheet's top near 254. It slows to a stop, so that it is the distance
     * and not a throw that closes it, and lets go. Returns once the frame after the release has been
     * drawn; the test's clock is left standing.
     *
     * The steps are unequal, as a finger's nearly always are. Exactly equal steps are their own case,
     * held by aSheetFollowsAFingerThatMovesInEqualSteps and the mouse's test beside it.
     */
    private fun dragShutAndLetGo() {
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
        compose.onNodeWithText("Release notes").performTouchInput {
            down(center)
            for (step in listOf(17f, 23f, 19f, 25f, 21f, 27f)) moveBy(Offset(0f, step), delayMillis = 16)
            for (step in listOf(1f, 2f, 1f, 2f, 1f)) moveBy(Offset(0f, step), delayMillis = 40)
            up()
        }
        compose.mainClock.advanceTimeByFrame()
    }

    /** One frame of the test's clock, 16 ms. */
    private fun frame() = compose.mainClock.advanceTimeByFrame()

    /** Is the sheet still on the screen? */
    private fun sheetIsThere() = compose.onAllNodesWithText("Rename").fetchSemanticsNodes().isNotEmpty()

    /** Where the sheet's top edge is now, as drawn: at rest, dragged, or on its way off. */
    private fun sheetTop() =
        compose.onNode(SemanticsMatcher.expectValue(SemanticsProperties.PaneTitle, "Release notes")).fetchSemanticsNode().positionInRoot.y

    /** The screen's height: the scrim fills it. */
    private fun screenHeight() = compose.onNodeWithContentDescription("Close").fetchSemanticsNode().size.height.toFloat()

    /**
     * How strong the scrim is as drawn, 0 to 1: the sheet's window drawn into a bitmap of its top
     * left corner, where the sheet never is, and one pixel of that read. (The test library's own
     * capture waits for a redraw that a dialog's window never reports here.) Needs real graphics.
     */
    private fun scrimStrength(): Float {
        val window = (compose.onNodeWithContentDescription("Close").fetchSemanticsNode().root as ViewRootForTest).view
        return compose.runOnUiThread<Float> {
            val corner = Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888)
            window.draw(Canvas(corner))
            (corner.getPixel(1, 1) ushr 24) / 255f
        }
    }

    /**
     * Let go past where it closes, a sheet carries on down and off the screen in 120 ms, and only then
     * is it removed: until then it is still there, moving down, and the screen has not been told.
     * The frames are 16 ms: the slide's first is the one after the release, so its 120 ms are up at
     * 144 ms after the release and not yet at 112.
     */
    @Test
    fun aSheetDraggedShutSlidesOffBeforeItIsRemoved() {
        var closed = 0
        sheetToDrag { closed++ }
        compose.waitForIdle()
        val screen = screenHeight()
        val rest = sheetTop()
        dragShutAndLetGo()   // 16 ms after the release
        compose.runOnIdle { assertEquals("one frame after the release the screen has not been told", 0, closed) }
        assertTrue(sheetIsThere())
        val letGo = sheetTop()
        assertTrue("let go past where it closes, 80 below where it stood ($rest, $letGo)", letGo > rest + 100f)
        repeat(3) { frame() }   // 64 ms
        compose.runOnIdle { assertEquals("half way through the screen has still not been told", 0, closed) }
        assertTrue(sheetIsThere())
        val midway = sheetTop()
        assertTrue("it is moving on down ($letGo, $midway)", midway > letGo + 20f)
        repeat(3) { frame() }   // 112 ms
        compose.runOnIdle { assertEquals("at 112 ms the screen has still not been told", 0, closed) }
        assertTrue("at 112 ms it is still there", sheetIsThere())
        var last = sheetTop()
        assertTrue("and further down still ($midway, $last)", last > midway)
        repeat(3) { frame(); if (sheetIsThere()) last = sheetTop() }   // 160 ms
        compose.runOnIdle { assertEquals("told once, by 160 ms", 1, closed) }
        assertTrue("and gone by then", !sheetIsThere())
        assertTrue("where it was last seen, its top edge was at the screen's bottom edge ($last, $screen)", last >= screen - 0.5f)
    }

    /**
     * The scrim fades as the sheet slides off, by the part of its way the sheet has gone. Read from
     * the pixels as drawn, at the slide's start and twice on the way.
     */
    @Test
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun theScrimFadesAsASheetDraggedShutSlidesOff() {
        sheetToDrag { }
        compose.waitForIdle()
        val screen = screenHeight()
        val full = scrimStrength()
        assertEquals("at rest the scrim is 55% black", .55f, full, .02f)
        dragShutAndLetGo()
        val from = sheetTop()
        val seen = ArrayList<Float>()
        for (sample in 0..2) {
            if (!sheetIsThere()) break
            val strength = scrimStrength()
            val gone = (sheetTop() - from) / (screen - from)
            assertEquals("with $gone of the way gone the scrim is weaker by that much", full * (1f - gone), strength, .03f)
            seen += gone
            repeat(2) { frame() }
        }
        assertTrue("one reading was taken part of the way down ($seen)", seen.any { it > .3f && it < .97f })
    }

    /** The arithmetic of that on its own: whole when the sheet has arrived, less by the way gone, nothing at the end. */
    @Test
    fun theScrimsStrengthIsItsArrivalLessTheWayGone() {
        assertEquals(1f, dsSheetScrimAlpha(1f, 0f), 0f)
        assertEquals(.5f, dsSheetScrimAlpha(1f, .5f), 0f)
        assertEquals(0f, dsSheetScrimAlpha(1f, 1f), 0f)
        assertEquals("arriving, nothing gone", .4f, dsSheetScrimAlpha(.4f, 0f), 0f)
        assertEquals("never below nothing", 0f, dsSheetScrimAlpha(1f, 1.2f), 0f)
    }

    /** A touch on the scrim while the sheet is sliding off closes it there and then, and the screen is told once. */
    @Test
    fun aTouchOnTheScrimWhileASheetSlidesOffClosesItAtOnce() {
        var closed = 0
        sheetToDrag { closed++ }
        dragShutAndLetGo()
        compose.runOnIdle { assertEquals(0, closed) }
        compose.onNodeWithContentDescription("Close").performClick()
        frame()
        compose.runOnIdle { assertEquals("told by the touch, 100 ms before the slide would have", 1, closed) }
        frame()
        assertTrue("and gone", !sheetIsThere())
        repeat(12) { frame() }
        compose.runOnIdle { assertEquals("told once: the slide that was cut short says nothing", 1, closed) }
    }

    /**
     * Nothing moves a sheet that is on its way off. A finger takes it again and throws it back up,
     * which would keep an open sheet open: it goes on down as if nothing had touched it, and the
     * screen is told once.
     */
    @Test
    fun aSecondDragWhileASheetSlidesOffIsIgnored() {
        var closed = 0
        sheetToDrag { closed++ }
        dragShutAndLetGo()
        var last = sheetTop()
        compose.onNodeWithText("Release notes").performTouchInput {
            down(center)
            for (step in listOf(-23f, -31f, -27f, -35f)) moveBy(Offset(0f, step), delayMillis = 8)
            up()
        }
        var frames = 0
        while (sheetIsThere() && frames < 20) {
            val now = sheetTop()
            assertTrue("it goes on down ($last, $now)", now >= last)
            last = now
            frame(); frames++
        }
        assertTrue("gone, ${frames * 16} ms after the second drag", !sheetIsThere())
        compose.runOnIdle { assertEquals(1, closed) }
    }

    /**
     * A sheet follows a finger step for step when every step is the same size too. Compose passes a
     * move on only when the pointer's place has changed on some node under it; a sheet that has just
     * followed one step sees the next step of the same size at the very same place on itself, and
     * with nothing standing still under the finger every second step was dropped (60 down moved the
     * sheet 22). The sheet has a node that stands still for this.
     */
    @Test
    fun aSheetFollowsAFingerThatMovesInEqualSteps() {
        var closed = 0
        sheetToDrag { closed++ }
        compose.waitForIdle()
        val rest = sheetTop()
        compose.onNodeWithText("Release notes").performTouchInput {
            down(center)
            repeat(60) { moveBy(Offset(0f, 1f), delayMillis = 16) }
        }
        compose.waitForIdle()
        assertEquals("60 down in steps of 1, less the 16 of slop", 44f, sheetTop() - rest, 0.5f)
        compose.onNodeWithText("Release notes").performTouchInput { up() }
        compose.waitForIdle()
        assertEquals("short of where it closes, it goes back", rest, sheetTop(), 0.5f)
        compose.runOnIdle { assertEquals(0, closed) }
    }

    /** The same from a mouse, which does move in whole pixels at a steady speed (without the still node: 31 of the 60). */
    @Test
    fun aSheetFollowsAMouseThatMovesInWholePixels() {
        var closed = 0
        sheetToDrag { closed++ }
        compose.waitForIdle()
        val rest = sheetTop()
        compose.onNodeWithText("Release notes").performMouseInput {
            moveTo(center)
            press()
            repeat(60) { moveBy(Offset(0f, 1f), delayMillis = 16) }
        }
        compose.waitForIdle()
        val moved = sheetTop() - rest
        assertTrue("60 down in steps of 1, less a mouse's fraction of slop ($moved)", moved > 57f && moved <= 60f)
        compose.onNodeWithText("Release notes").performMouseInput { release() }
        compose.waitForIdle()
        assertEquals("short of where it closes, it goes back", rest, sheetTop(), 0.5f)
        compose.runOnIdle { assertEquals(0, closed) }
    }

    /** With motion still (a preview, a screenshot) there is no slide: the frame after the release it is gone. */
    @Test
    fun withMotionStillASheetDraggedShutIsGoneAtOnce() {
        var closed = 0
        sheetToDrag(still = true) { closed++ }
        dragShutAndLetGo()
        compose.runOnIdle { assertEquals(1, closed) }
        compose.onNodeWithText("Rename").assertDoesNotExist()
    }

    /** The same when the phone has animations turned off, which is what reduced motion is on Android. */
    @Test
    fun withAnimationsOffASheetDraggedShutIsGoneAtOnce() {
        val settings = InstrumentationRegistry.getInstrumentation().targetContext.contentResolver
        Settings.Global.putFloat(settings, Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        try {
            var closed = 0
            sheetToDrag { closed++ }
            dragShutAndLetGo()
            compose.runOnIdle { assertEquals(1, closed) }
            compose.onNodeWithText("Rename").assertDoesNotExist()
        } finally {
            Settings.Global.putFloat(settings, Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
        }
    }

    /**
     * Only a finger moves a sheet. A key or a mouse wheel scrolls the list, and what the list cannot use
     * goes nowhere: there is no release after it to settle a sheet that had moved.
     */
    @Test
    fun aKeyOrAWheelLeavesTheSheetWhereItIs() {
        // A keyboard is in use: out of touch mode a row can take the focus.
        InstrumentationRegistry.getInstrumentation().setInTouchMode(false)
        var closed = 0
        sheetToDrag { closed++ }
        val top = { compose.onNodeWithText("Rename").fetchSemanticsNode().positionInRoot.y }
        val rest = top()
        compose.onNodeWithText("Rename").requestFocus()
        compose.onNodeWithText("Rename").assertIsFocused()
        for (key in listOf(Key.PageUp, Key.PageDown)) {
            compose.onNodeWithText("Rename").performKeyInput { pressKey(key) }
            compose.waitForIdle()
            assertEquals("after $key", rest, top(), 0.5f)
        }
        for (turn in listOf(-6f, 6f)) {
            compose.onNodeWithText("Rename").performMouseInput { scroll(turn) }
            compose.waitForIdle()
            assertEquals("after the wheel turned $turn", rest, top(), 0.5f)
        }
        compose.onNodeWithText("Rename").assertIsDisplayed()
        compose.runOnIdle { assertEquals(0, closed) }
    }

    /**
     * A mouse button is not a finger. With a button held (the wheel's own click is one) the wheel turned
     * up past the top of a long list still only scrolls the list: the sheet stays where it is.
     */
    @Test
    fun aWheelWithAMouseButtonHeldLeavesTheSheetWhereItIs() {
        var closed = 0
        compose.setContent {
            DsTheme {
                DsBottomSheet({ closed++ }, title = "Release notes") { repeat(40) { DsSheetRow("pencil", "Row $it", {}) } }
            }
        }
        val titleTop = { compose.onNodeWithText("Release notes").fetchSemanticsNode().positionInRoot.y }
        val firstRowTop = { compose.onNodeWithText("Row 0").fetchSemanticsNode().positionInRoot.y }
        val rest = titleTop()
        val listAtTop = firstRowTop()
        // The pointer goes over the rows, a little under the title, and stays there.
        compose.onNodeWithText("Release notes").performMouseInput { moveTo(center + Offset(0f, 120f)); scroll(10f) }
        compose.waitForIdle()
        assertTrue("the list scrolled down first", firstRowTop() < listAtTop - 100f)
        compose.onNodeWithText("Release notes").performMouseInput { press() }
        compose.onNodeWithText("Release notes").performMouseInput { scroll(-200f) }
        compose.onNodeWithText("Release notes").performMouseInput { release() }
        compose.waitForIdle()
        assertEquals("the list is back at its top", listAtTop, firstRowTop(), 0.5f)
        assertEquals("the sheet has not moved", rest, titleTop(), 0.5f)
        compose.runOnIdle { assertEquals(0, closed) }
    }

    /**
     * The rule itself, without a keyboard: a scroll that reaches the sheet from its list with no finger
     * down (what a key or a wheel sends) does not move it; the same scroll under a finger does.
     */
    @Test
    fun aScrollWithNoFingerDownDoesNotMoveTheSheet() {
        val fromTheList = NestedScrollDispatcher()
        compose.setContent {
            DsTheme {
                DsBottomSheet({}, title = "Release notes") {
                    Box(Modifier.nestedScroll(object : NestedScrollConnection {}, fromTheList)) { DsSheetRow("pencil", "Rename", {}) }
                }
            }
        }
        val top = { compose.onNodeWithText("Rename").fetchSemanticsNode().positionInRoot.y }
        val rest = top()
        compose.runOnIdle { fromTheList.dispatchPostScroll(Offset.Zero, Offset(0f, 184f), NestedScrollSource.UserInput) }
        compose.waitForIdle()
        assertEquals("no finger down", rest, top(), 0.5f)
        compose.onNodeWithText("Rename").performTouchInput { down(center) }
        compose.runOnIdle { fromTheList.dispatchPostScroll(Offset.Zero, Offset(0f, 40f), NestedScrollSource.UserInput) }
        compose.waitForIdle()
        assertEquals("under a finger", rest + 40f, top(), 0.5f)
        compose.onNodeWithText("Rename").performTouchInput { up() }
    }

    /**
     * Inside DsTheme a small control takes touches in an area of DsDimens.Touch (44), not Compose's own 48.
     * A menu and a sheet are windows of their own, which take the phone's setting again: it holds in them too.
     */
    @Test
    fun theSmallestTouchAreaIsFortyFour() {
        var inside: DpSize? = null
        var outside: DpSize? = null
        var inMenu: DpSize? = null
        var inSheet: DpSize? = null
        compose.setContent {
            outside = LocalViewConfiguration.current.minimumTouchTargetSize
            DsTheme {
                inside = LocalViewConfiguration.current.minimumTouchTargetSize
                Box {
                    DsMenu(true, {}) {
                        inMenu = LocalViewConfiguration.current.minimumTouchTargetSize
                        DsMenuItem("Rename", {})
                    }
                }
                DsBottomSheet({}, title = "Sheet") {
                    inSheet = LocalViewConfiguration.current.minimumTouchTargetSize
                    DsSheetRow("pencil", "Edit", {})
                }
            }
        }
        compose.onNodeWithText("Rename").assertIsDisplayed()
        compose.onNodeWithText("Edit").assertIsDisplayed()
        compose.runOnIdle {
            assertEquals(DpSize(48.dp, 48.dp), outside)
            assertEquals(DpSize(44.dp, 44.dp), inside)
            assertEquals("inside an open menu", DpSize(44.dp, 44.dp), inMenu)
            assertEquals("inside an open sheet", DpSize(44.dp, 44.dp), inSheet)
        }
    }

    // ─── What the side by side with the web found (UAT's final pass): the same boxes as CSS draws ───

    /** A pressed or focused state that stays, for a still look at it. */
    private fun held(now: Interaction): MutableInteractionSource = object : MutableInteractionSource {
        override val interactions: Flow<Interaction> = flowOf(now)
        override suspend fun emit(interaction: Interaction) {}
        override fun tryEmit(interaction: Interaction): Boolean = true
    }

    private fun box(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()
    private fun near(what: String, want: Dp, got: Dp, by: Dp = 0.5.dp) = assertTrue("$what: wanted $want, was $got", abs(want.value - got.value) <= by.value)

    /** A line of text is a box as high as its line height, with or without a line limit, on one line or two: a 13 / 19.5 title is 19.5 high, as in CSS. */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    fun aLineOfTextIsAsHighAsItsLineHeight() {
        compose.setContent {
            DsTheme {
                Column {
                    Text("Names and buttons", style = DsType.Label, modifier = Modifier.testTag("label"))
                    Text("128", style = DsType.Count, modifier = Modifier.testTag("count"))
                    Text("Descriptions\nand card text", style = DsType.Desc, modifier = Modifier.testTag("desc"))
                    Text("Running text", style = DsType.Body, modifier = Modifier.testTag("body"))
                    Text("A card's title", style = DsType.CardTitle, modifier = Modifier.testTag("title"))
                    Text("A menu item's description", style = DsType.MenuDesc, modifier = Modifier.testTag("menudesc"))
                }
            }
        }
        near("Label 13 / 19.5", 19.5.dp, box("label").height)
        near("Count 10 / 16", 16.dp, box("count").height)
        near("Desc 12.5 / 19.375, two lines", 38.75.dp, box("desc").height)
        near("Body 14 / 22.4", 22.4.dp, box("body").height)
        near("CardTitle 13 / 18.85", 18.85.dp, box("title").height)
        near("MenuDesc 12 / 17.4", 17.4.dp, box("menudesc").height)
    }

    /**
     * Type sets as wide as the font's own advances say, as the web sets it: these are the same words measured
     * in Chrome with the same font files and linear metrics. Hinted to whole pixels, as the platform sets text
     * by default, Geist at 400 came out 1 to 2% narrower (the first line 259.4).
     */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    fun typeSetsAsWideAsTheFontsOwnAdvances() {
        val lines = listOf(
            Triple("Running text reads like this on the phone.", DsType.Body, 264.44f),
            Triple("Meta, counts and hints", DsType.Meta, 124.64f),
            Triple("Descriptions and card text, a little quieter.", DsType.Desc, 236.33f),
            Triple("A row of a bottom sheet", DsType.SheetRow, 163.67f),
            Triple("Closed while idle", DsType.Pill, 93.05f),
            Triple("Names and buttons", DsType.Label, 118.01f),
            Triple("A small button's label", DsType.LabelSm, 119.69f),
        )
        compose.setContent {
            DsTheme { Column { lines.forEachIndexed { i, (words, style, _) -> Text(words, style = style, maxLines = 1, softWrap = false, modifier = Modifier.testTag("line$i")) } } }
        }
        // A text's box is a whole number of pixels, rounded up: 0.38 dp at most on this screen.
        lines.forEachIndexed { i, (words, _, wide) -> near("\"$words\"", wide.dp, box("line$i").width, by = 0.6.dp) }
    }

    /** A hairline lies outside the padding, as a CSS border does: each bordered component is the web's size. */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    fun aBorderLiesOutsideThePadding() {
        compose.setContent {
            DsTheme {
                Column(Modifier.width(360.dp)) {
                    DsButton("Save", {}, Modifier.testTag("button"))
                    DsButton("Save", {}, Modifier.testTag("primary"), variant = DsButtonVariant.Primary)
                    DsButton("Save", {}, Modifier.testTag("small"), small = true)
                    Text("Save", style = DsType.Label, maxLines = 1, modifier = Modifier.testTag("save"))
                    Text("Save", style = DsType.LabelSm, maxLines = 1, modifier = Modifier.testTag("save-small"))
                    DsKeycap("Enter", Modifier.testTag("keycap"))
                    Text("Enter", style = DsType.MonoSmall, maxLines = 1, modifier = Modifier.testTag("enter"))
                    DsComposerField("", {}, Modifier.testTag("composer").fillMaxWidth(), placeholder = "Message Claude") { DsIconButton("paperclip", "Attach", {}) }
                    DsCard(Modifier.testTag("card")) {
                        DsCardTitle("Tokens", Modifier.testTag("card-title"))
                        DsCardMeta(Modifier.testTag("card-meta")) { Text("2 of 2") }
                    }
                    DsCard(Modifier.testTag("card-body-only")) { DsCardBody("One line of text") }
                    DsCard(Modifier.testTag("card-title-body")) { DsCardTitle("Tokens"); DsCardBody("One line of text") }
                    DsCard(Modifier.testTag("card-body-meta")) { DsCardBody("One line of text"); DsCardMeta { Text("2 of 2") } }
                    DsMenuPanel(Modifier.testTag("menu")) {
                        DsMenuItem("Pick a date and time", {}, Modifier.testTag("one-line"), keycap = "7")
                        DsMenuItem("Accept edits", {}, Modifier.testTag("two-lines"), description = "Edits files", selected = false, keycap = "2")
                        DsMenuItem("Plan", {}, Modifier.testTag("two-lines-slot"), description = "Plans first", selected = false) { DsKeycap("9") }
                    }
                }
            }
        }
        near("a button: 1 + 12 + its label + 12 + 1", box("save").width + 26.dp, box("button").width)
        near("a primary button has the same clear hairline", box("save").width + 26.dp, box("primary").width)
        near("a small button: 1 + 10 + its label + 10 + 1", box("save-small").width + 22.dp, box("small").width)
        near("a keycap: 1 + 5 + its key + 5 + 1", box("enter").width + 12.dp, box("keycap").width)
        near("a keycap: 1 + 3 + 11 + 3 + 2", 20.dp, box("keycap").height)
        // Six parts, each a whole number of pixels on this screen (a hairline is 3 px, not 2.625): up to 0.7 over.
        near("an empty composer with its tools: 1 + 10 + 36 + 28 + 6 + 1", 82.dp, box("composer").height, by = 1.dp)
        near("a card's text starts 1 + 12 from its edge", 13.dp, box("card-title").left - box("card").left)
        near("and 1 + 12 from its top", 13.dp, box("card-title").top - box("card").top)
        near("a card's meta line is 12 under its title when no body is between them", 12.dp + 18.dp, box("card-meta").bottom - box("card-title").bottom)
        near("a card of a title and a meta line: 1 + 12 + 18.85 + 12 + 18 + 12 + 1", 74.85.dp, box("card").height, by = 1.dp)   // seven parts, each a whole number of pixels
        near("a card of a body alone has no 6 above it: 1 + 12 + 19.375 + 12 + 1", 45.4.dp, box("card-body-only").height, by = 1.dp)
        near("a body under a title sits 6 under it: 1 + 12 + 18.85 + 6 + 19.375 + 12 + 1", 70.2.dp, box("card-title-body").height, by = 1.dp)
        near("a body and a meta line: 1 + 12 + 19.375 + 12 + 18 + 12 + 1", 75.4.dp, box("card-body-meta").height, by = 1.dp)
        // A key's name at an item's end: 1 down beside a description (the web's margin-top), which a keycap put in the
        // slot by hand does not get; in the middle of an item of one line.
        val two = compose.onNodeWithText("2", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val slot = compose.onNodeWithText("9", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val one = compose.onNodeWithText("7", useUnmergedTree = true).getUnclippedBoundsInRoot()
        near("a keycap beside a description sits 1 down", 1.dp, (two.top - box("two-lines").top) - (slot.top - box("two-lines-slot").top))
        near("a keycap in an item of one line: in its middle", (box("one-line").top + box("one-line").bottom) / 2, (one.top + one.bottom) / 2)
        near("a menu's item starts 1 + 6 from the menu's edge", 7.dp, box("one-line").left - box("menu").left)
        near("a menu item of one line is 44 high", 44.dp, box("one-line").height)
        near("a menu item of two lines: 8 + 19.5 + 2 + 17.4 + 8", 54.9.dp, box("two-lines").height)
    }

    /** An item of one line sits in the middle of its 44, title and what is at its end alike. */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    fun aMenuItemOfOneLineIsCentredInIts44() {
        compose.setContent {
            DsTheme {
                DsMenuPanel {
                    DsMenuItem("Tonight", {}, Modifier.testTag("item"), tick = false) { DsMenuValue("22:00", Modifier.testTag("value"), mono = true) }
                }
            }
        }
        val item = box("item")
        val title = compose.onNodeWithText("Tonight", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val value = box("value")
        near("the title's middle", (item.top + item.bottom) / 2, (title.top + title.bottom) / 2)
        near("the value's middle", (item.top + item.bottom) / 2, (value.top + value.bottom) / 2)
        near("no tick's space: the title starts at the item's padding", 8.dp, title.left - item.left)
    }

    /** The split button without its second half is Send by itself: one button, 28 square. */
    @Test
    fun theSplitButtonsPlainHalfStandsAlone() {
        var sent = 0
        compose.setContent { DsTheme { DsSplitButton("arrow-up", "Send", { sent++ }, modifier = Modifier.testTag("split")) } }
        compose.onAllNodes(hasClickAction()).assertCountEquals(1)
        compose.onNodeWithContentDescription("Send").assertHasClickAction().performClick()
        compose.runOnIdle { assertEquals(1, sent) }
        near("28 wide", 28.dp, box("split").width)
        near("28 high", 28.dp, box("split").height)
    }

    /** A menu's closing note is on the screen under its items, in the panel and when the menu floats. */
    @Test
    fun aMenuSaysWhatAChoiceCosts() {
        val note = "Changing the model re-reads the whole conversation once (272.2k tokens)"
        compose.setContent {
            DsTheme {
                Column {
                    DsMenuPanel(title = "Model", note = note) { DsMenuItem("Opus 5.5", {}, Modifier.testTag("last-item"), selected = true) }
                    // With a figure in it, as a span: the same words reach the screen.
                    DsMenuPanel(note = buildAnnotatedString { append("Re-reads "); withStyle(DsType.Figures.toSpanStyle()) { append("272.2k") }; append(" tokens") }) { DsMenuItem("Haiku 5.5", {}, selected = false) }
                    Box { DsMenu(true, {}, note = "It costs nothing") { DsMenuItem("Fable 5.2", {}, selected = false) } }
                }
            }
        }
        compose.onNodeWithText(note).assertIsDisplayed()
        assertTrue("the note is under the items", compose.onNodeWithText(note).getUnclippedBoundsInRoot().top >= box("last-item").bottom)
        compose.onNodeWithText("It costs nothing").assertIsDisplayed()
        compose.onNodeWithText("Re-reads 272.2k tokens").assertIsDisplayed()
    }

    /**
     * The floating menu's shadow arrives with it: part way through the fade there is shadow under the panel,
     * weaker than at the end, and not nothing until the last frame. (The popup's own window is clear, so a
     * pixel's alpha is what was drawn there.)
     */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun theMenusShadowFadesInWithIt() {
        compose.mainClock.autoAdvance = false
        var open by mutableStateOf(false)
        compose.setContent {
            DsTheme {
                Box(Modifier.fillMaxSize().background(DsColors.Bg0).padding(60.dp)) {
                    Box {
                        DsButton("Open", { open = true })
                        DsMenu(open, { open = false }, Modifier.testTag("panel")) { DsMenuItem("One", {}); DsMenuItem("Two", {}) }
                    }
                }
            }
        }
        compose.mainClock.advanceTimeByFrame()
        compose.runOnUiThread { open = true }
        // How strong the panel's fill and the shadow 6 under it are, frame by frame through the 180 ms.
        val fills = ArrayList<Int>()
        val shadows = ArrayList<Int>()
        repeat(20) {
            compose.mainClock.advanceTimeByFrame()
            val there = compose.onAllNodes(hasTestTag("panel")).fetchSemanticsNodes()
            if (there.isNotEmpty()) {
                val node = there.first()
                val view = (node.root as ViewRootForTest).view
                val density = view.resources.displayMetrics.density
                val picture = compose.runOnUiThread<Bitmap> { Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) } }
                val r = node.boundsInRoot
                fills += picture.getPixel(r.center.x.toInt(), (r.bottom - 20 * density).toInt()) ushr 24
                shadows += picture.getPixel(r.center.x.toInt(), (r.bottom + 6 * density).toInt()) ushr 24
            }
        }
        val midway = fills.indices.filter { fills[it] in 60..230 }
        assertTrue("some frames show the panel part of the way in ($fills)", midway.isNotEmpty())
        for (i in midway) assertTrue("frame $i: the panel is at ${fills[i]} of 255 and there is shadow under it (${shadows[i]})", shadows[i] > 0)
        assertTrue("part of the way in the shadow is weaker than at the end ($shadows)", shadows[midway.first()] < shadows.last())
        assertTrue("at the end the shadow is whole (${shadows.last()})", shadows.last() in 55..95)
    }

    /** A menu item that ends in a switch is the switch: it says on or off, a touch anywhere on it flips it, and it is never "selected". */
    @Test
    fun aMenuItemThatEndsInASwitchIsTheSwitch() {
        var on by mutableStateOf(false)
        var touched = 0
        compose.setContent {
            DsTheme {
                DsMenuPanel {
                    DsMenuItem("Ultracode", { on = !on; touched++ }, Modifier.testTag("ultracode"), description = "For big tasks", checked = on)
                    DsMenuItem("Fast mode", { touched += 100 }, Modifier.testTag("fast"), description = "Not available on older models", checked = false, unavailable = true)
                }
            }
        }
        val item = compose.onNodeWithTag("ultracode")
        item.assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Switch)).assertIsOff()
        item.assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.Selected))
        item.performClick()
        item.assertIsOn()
        item.performClick()
        item.assertIsOff()
        compose.onNodeWithTag("fast").assertIsOff().assertIsNotEnabled().performClick()
        compose.runOnIdle { assertEquals(2, touched) }
        // One control, not two: the drawn switch says nothing of its own.
        compose.onAllNodes(isToggleable()).assertCountEquals(2)
    }

    /** A sheet row that opens something further ends in a chevron, 4 after its value. */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    fun aSheetRowsChevronIsFourAfterItsValue() {
        compose.setContent { DsTheme { Column(Modifier.width(360.dp)) { DsSheetRow("clock", "Scheduled messages", {}, Modifier.testTag("row"), value = "1", mono = true, chevron = true) } } }
        val value = compose.onNodeWithText("1", useUnmergedTree = true).getUnclippedBoundsInRoot()
        near("the row's padding 12, the chevron 14, then 4", 30.dp, box("row").right - value.right)
    }

    /**
     * Pressed is what the document says, read from the pixels: a button and each half of the split button
     * keep their fill (they only shrink); an icon button, a tab and a segment take the --bg3 fill.
     */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    @GraphicsMode(GraphicsMode.Mode.NATIVE)
    fun pressedLooksAreTheDocuments() {
        val press = held(PressInteraction.Press(Offset.Zero))
        compose.setContent {
            CompositionLocalProvider(LocalInspectionMode provides true) {
                DsTheme {
                    Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        DsButton("Resume", {}, Modifier.testTag("default"), interactionSource = press)
                        DsButton("Compact", {}, Modifier.testTag("primary"), variant = DsButtonVariant.Primary, interactionSource = press)
                        DsButton("New session", {}, Modifier.testTag("ghost"), variant = DsButtonVariant.Ghost, interactionSource = press)
                        DsButton("Delete", {}, Modifier.testTag("danger"), variant = DsButtonVariant.Danger, interactionSource = press)
                        DsSplitButton("arrow-up", "Send", {}, "Send later", {}, Modifier.testTag("split"), interactionSource = press, moreInteractionSource = press)
                        DsIconButton("pin", "Pin", {}, Modifier.testTag("icon-button"), interactionSource = press)
                        DsTab("Kanban", false, {}, Modifier.testTag("tab"), interactionSource = press)
                        DsSegmented(listOf("Board", "List"), 0, {}, Modifier.testTag("segmented"), itemSource = { if (it == 1) press else null })
                    }
                }
            }
        }
        compose.waitForIdle()
        val view = (compose.onNodeWithTag("default").fetchSemanticsNode().root as ViewRootForTest).view
        val density = view.resources.displayMetrics.density
        val picture = compose.runOnUiThread<Bitmap> { Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888).also { view.draw(Canvas(it)) } }
        // The colour a little way in from a component's left edge (past its border, before its content), half way down.
        fun fill(tag: String, inFromLeft: Dp = 4.dp, inFromRight: Dp? = null): Int {
            val b = box(tag)
            val x = if (inFromRight != null) b.right - inFromRight else b.left + inFromLeft
            return picture.getPixel((x.value * density).toInt(), (((b.top + b.bottom) / 2).value * density).toInt())
        }
        assertEquals("a pressed default button keeps --bg2", DsColors.Bg2.toArgb(), fill("default"))
        assertEquals("a pressed primary button keeps --t1", DsColors.T1.toArgb(), fill("primary"))
        assertEquals("a pressed ghost button has no fill", DsColors.Bg0.toArgb(), fill("ghost"))
        assertEquals("a pressed danger button keeps --bg2", DsColors.Bg2.toArgb(), fill("danger"))
        assertEquals("a pressed main half keeps --t1", DsColors.T1.toArgb(), fill("split"))
        assertEquals("a pressed more half keeps --t1", DsColors.T1.toArgb(), fill("split", inFromRight = 3.dp))
        assertEquals("a pressed icon button takes --bg3", DsColors.Bg3.toArgb(), fill("icon-button", inFromLeft = 3.dp))
        assertEquals("a pressed tab takes --bg3", DsColors.Bg3.toArgb(), fill("tab", inFromLeft = 3.dp))
        assertEquals("a pressed segment takes --bg3", DsColors.Bg3.toArgb(), fill("segmented", inFromRight = 6.dp))
        assertEquals("the segment that is on, beside it, is on --bg3 as well", DsColors.Bg3.toArgb(), fill("segmented", inFromLeft = 6.dp))
    }

    // ─── The floating menu on a phone, and a card whose title changes (the review of the side by side) ───

    /** The floating menu with the permission modes' longest lines, and the same panel drawn in place. */
    private fun menusInPlaceAndFloating(open: () -> Boolean) = compose.setContent {
        DsTheme {
            Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                DsMenuPanel(Modifier.testTag("in-place")) { WideItems() }
                Box {
                    DsButton("Open", {})
                    DsMenu(open(), {}, Modifier.testTag("floating")) { WideItems() }
                }
            }
        }
    }

    @Composable
    private fun WideItems() {
        DsMenuItem("Auto", {}, description = "Runs what it judges lower-risk, blocks the rest, rarely asks", selected = true, keycap = "4")
        DsMenuItem("Don't ask", {}, description = "Never asks. Anything not already allowed is refused.", selected = false, keycap = "5")
    }

    /** Where a floating menu's panel is on the screen, in dp: its popup's window is placed by the window's own x and y. */
    private class OnScreen(
        val left: Float, val right: Float, val width: Float, val height: Float, val screen: Float, val windowLeft: Float, val windowRight: Float, val noLimits: Boolean,
        val top: Float, val bottom: Float, val screenHeight: Float,
    )

    private fun onScreen(tag: String): OnScreen {
        val node = compose.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes().first()
        val view = (node.root as ViewRootForTest).view
        val d = view.resources.displayMetrics.density
        val window = view.rootView.layoutParams as WindowManager.LayoutParams
        val r = node.boundsInRoot
        return OnScreen(
            left = (window.x + r.left) / d, right = (window.x + r.right) / d, width = r.width / d, height = r.height / d,
            screen = view.resources.displayMetrics.widthPixels / d, windowLeft = window.x / d, windowRight = (window.x + view.width) / d,
            noLimits = window.flags and WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS != 0,
            top = (window.y + r.top) / d, bottom = (window.y + r.bottom) / d, screenHeight = view.resources.displayMetrics.heightPixels / d,
        )
    }

    private fun aFloatingMenuKeepsItsWidth() {
        var open by mutableStateOf(false)
        menusInPlaceAndFloating { open }
        compose.waitForIdle()
        val inPlace = box("in-place")
        compose.runOnUiThread { open = true }
        compose.waitForIdle()
        val menu = onScreen("floating")
        near("a wide menu is the screen less 8 on each side, floating as in place", inPlace.width, menu.width.dp)
        near("which is the screen's width less 16", (menu.screen - 16f).dp, menu.width.dp)
        near("as high as in place: its lines wrap no more", inPlace.height, menu.height.dp)
        near("8 from the left edge", 8.dp, menu.left.dp)
        near("8 from the right edge", (menu.screen - 8f).dp, menu.right.dp)
    }

    /**
     * A menu that floats is as wide as the same menu drawn in place: the screen less 8 on each side for a wide
     * one. A popup's content is never measured wider than the display, and the shadow's room on both sides (2 x 44)
     * used to come off the panel: 322 for 395 on this phone, its descriptions wrapping to more lines.
     */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    fun aFloatingMenuIsAsWideAsThePanelDrawnInPlace() = aFloatingMenuKeepsItsWidth()

    /** The same on a narrower phone, 360 wide: 344. */
    @Test
    @Config(sdk = [35], qualifiers = "w360dp-h640dp-xhdpi")
    fun aFloatingMenuKeepsItsWidthOnANarrowPhone() = aFloatingMenuKeepsItsWidth()

    /**
     * A menu from a control at the screen's right edge ends 8 from that edge, lined up as MenuPosition says, and
     * its window (the panel and the shadow's room) reaches past the edge: the popup is not clipped to the screen
     * (clippingEnabled = false), or Android would move the whole window back inside and the panel with it.
     */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    fun aMenuAtTheScreensEdgeIsNotMovedBackInside() {
        var open by mutableStateOf(false)
        compose.setContent {
            DsTheme {
                Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                    Box(Modifier.align(Alignment.TopEnd).padding(4.dp)) {
                        DsButton("Open", {})
                        DsMenu(open, {}, Modifier.testTag("edge"), alignEnd = true) { DsMenuItem("One", {}); DsMenuItem("Two", {}) }
                    }
                }
            }
        }
        compose.runOnUiThread { open = true }
        compose.waitForIdle()
        val menu = onScreen("edge")
        assertTrue("the popup's window may lie past the screen's edges", menu.noLimits)
        near("the panel ends 8 from the right edge", (menu.screen - 8f).dp, menu.right.dp)
        assertTrue("and its window, with the shadow's room, reaches past that edge (${menu.windowRight} of ${menu.screen})", menu.windowRight > menu.screen + 30f)
    }

    /**
     * A menu stays where it belongs while its panel changes width under it. A popup is placed again only when
     * its content's size changes or a state read while placing it does; a panel that nearly fills the display
     * leaves the content the display's size whatever its own, so the room round it has to be that state. Before
     * it was, the window stayed and the panel slid inside it, off the screen's edge.
     */
    private fun aMenuKeepsItsPlaceWhileItsPanelChangesWidth(alignEnd: Boolean) {
        var inner by mutableStateOf(800)
        compose.setContent {
            DsTheme {
                Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                    Box(Modifier.align(if (alignEnd) Alignment.TopEnd else Alignment.TopStart).padding(20.dp)) {
                        DsButton("Open", {}, Modifier.testTag("control"))
                        DsMenu(true, {}, Modifier.testTag("menu"), alignEnd = alignEnd) {
                            Spacer(Modifier.width(with(LocalDensity.current) { inner.toDp() }).height(40.dp))
                        }
                    }
                }
            }
        }
        compose.waitForIdle()
        val control = box("control")
        // Widths in pixels of one parity, growing past where the room starts to give way and back.
        for (next in listOf(800, 860, 900, 940, 980, 1020, 1040, 980, 900, 860, 800)) {
            compose.runOnUiThread { inner = next }
            compose.waitForIdle()
            val menu = onScreen("menu")
            val wanted = if (alignEnd) control.right.value - menu.width else control.left.value
            val belongs = wanted.coerceIn(8f, (menu.screen - 8f - menu.width).coerceAtLeast(8f))
            near("inner $next px: the panel is at its control, or 8 from the edge where it would pass it", belongs.dp, menu.left.dp)
            assertTrue("inner $next px: never past an edge (${menu.left} to ${menu.right} of ${menu.screen})", menu.left > 7.5f && menu.right < menu.screen - 7.5f)
        }
    }

    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    fun aMenuFromTheLeftKeepsItsPlaceWhileItsPanelGrows() = aMenuKeepsItsPlaceWhileItsPanelChangesWidth(alignEnd = false)

    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    fun aMenuFromTheRightKeepsItsPlaceWhileItsPanelGrows() = aMenuKeepsItsPlaceWhileItsPanelChangesWidth(alignEnd = true)

    /** The same for its height, on a short screen (a phone on its side): under its control while it fits there, never past the top or the bottom. */
    @Test
    @Config(sdk = [35], qualifiers = "w800dp-h360dp-xhdpi")
    fun aMenuKeepsItsPlaceWhileItsPanelGrowsTaller() {
        var inner by mutableStateOf(300)
        compose.setContent {
            DsTheme {
                Box(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                    Box(Modifier.padding(20.dp)) {
                        DsButton("Open", {}, Modifier.testTag("control"))
                        DsMenu(true, {}, Modifier.testTag("menu")) {
                            Spacer(Modifier.width(200.dp).height(with(LocalDensity.current) { inner.toDp() }))
                        }
                    }
                }
            }
        }
        compose.waitForIdle()
        val control = box("control")
        for (next in listOf(300, 520, 560, 600, 640, 660, 600, 520, 560, 640, 300)) {
            compose.runOnUiThread { inner = next }
            compose.waitForIdle()
            val menu = onScreen("menu")
            // MenuPosition's rule: 4 under its control while it fits above the bottom margin, else above it, and never above the top margin.
            val under = control.bottom.value + 4f
            val belongs = if (under + menu.height <= menu.screenHeight - 8f) under else (control.top.value - 4f - menu.height).coerceAtLeast(8f)
            near("inner $next px: the panel's top is where its place is", belongs.dp, menu.top.dp)
            assertTrue("inner $next px: never past the top or the bottom (${menu.top} to ${menu.bottom} of ${menu.screenHeight})", menu.top > 7.5f && menu.bottom < menu.screenHeight - 7.5f)
        }
    }

    /** A second half is a button of its own and has to say what it does; a menu item ends in one thing. */
    @Test
    fun whatCannotBeBuilt() {
        val split = runCatching { compose.setContent { DsTheme { DsSplitButton("arrow-up", "Send", {}, onMore = {}) } }; compose.waitForIdle() }.exceptionOrNull()
        assertTrue("a split button with a second half and no label for it: $split", split is IllegalArgumentException && split.message.orEmpty().contains("moreLabel"))
    }

    @Test
    fun aMenuItemEndsInOneThing() {
        val both = runCatching { compose.setContent { DsTheme { DsMenuPanel { DsMenuItem("Manual", {}, keycap = "1") { DsMenuValue("On") } } } }; compose.waitForIdle() }.exceptionOrNull()
        assertTrue("a menu item with a keycap and something else at its end: $both", both is IllegalArgumentException && both.message.orEmpty().contains("one thing"))
    }

    /**
     * A card sets the gap under its title when it is measured, so a title that is swapped for another (another
     * call, another key, one of two leaving) or taken out is right in the same frame: never a title and a body
     * with no 6 between them, never a body with a 6 and no title above it.
     */
    @Test
    @Config(sdk = [35], qualifiers = PHONE)
    fun aCardIsRightWhileItsTitleChanges() {
        compose.mainClock.autoAdvance = false
        var second by mutableStateOf(false)
        var id by mutableStateOf(1)
        var both by mutableStateOf(true)
        var titled by mutableStateOf(true)
        compose.setContent {
            DsTheme {
                Column(Modifier.width(360.dp)) {
                    DsCard(Modifier.testTag("title-and-body")) { DsCardTitle("Title"); DsCardBody("One line of text") }
                    DsCard(Modifier.testTag("body-alone")) { DsCardBody("One line of text") }
                    DsCard(Modifier.testTag("if-else")) { if (second) DsCardTitle("Second") else DsCardTitle("First"); DsCardBody("One line of text") }
                    DsCard(Modifier.testTag("keyed")) { key(id) { DsCardTitle("Title") }; DsCardBody("One line of text") }
                    DsCard(Modifier.testTag("two-then-one")) { DsCardTitle("Title"); if (both) DsCardTitle("Second line of the title"); DsCardBody("One line of text") }
                    DsCard(Modifier.testTag("taken-out")) { if (titled) DsCardTitle("Title"); DsCardBody("One line of text") }
                }
            }
        }
        compose.mainClock.advanceTimeByFrame()
        fun high(tag: String) = box(tag).height
        val withTitle = high("title-and-body")
        val alone = high("body-alone")
        val twoTitles = high("two-then-one")
        near("a body under a title: 1 + 12 + 18.85 + 6 + 19.375 + 12 + 1", 70.2.dp, withTitle, by = 1.dp)
        near("a body alone: 1 + 12 + 19.375 + 12 + 1", 45.4.dp, alone, by = 1.dp)
        // The same height, to a tenth of a dp: the wrong ones are 6 away (a body with no 6 under its title, or with a 6 and no title).
        fun same(a: Dp, b: Dp) = abs(a.value - b.value) < 0.1f
        for (tag in listOf("if-else", "keyed", "taken-out")) assertTrue("$tag before: ${high(tag)}", same(withTitle, high(tag)))
        compose.runOnUiThread { second = true; id = 2; both = false; titled = false }
        repeat(5) { frame ->
            compose.mainClock.advanceTimeByFrame()
            assertTrue("a title swapped for another call, frame $frame: ${high("if-else")}", same(withTitle, high("if-else")))
            assertTrue("a title whose key changed, frame $frame: ${high("keyed")}", same(withTitle, high("keyed")))
            assertTrue("one of two titles leaving, frame $frame: ${high("two-then-one")}", same(twoTitles, high("two-then-one")) || same(withTitle, high("two-then-one")))
            assertTrue("a title taken out, frame $frame: ${high("taken-out")}", same(withTitle, high("taken-out")) || same(alone, high("taken-out")))
        }
        assertTrue("one of two titles has left: ${high("two-then-one")}", same(withTitle, high("two-then-one")))
        assertTrue("the title is out: ${high("taken-out")}", same(alone, high("taken-out")))
    }

    // A bar's icon-only select is its icon and chevron: it leaves the address beside it its room.
    @Test fun anIconOnlySelectIsNarrow() {
        compose.setContent { DsTheme { androidx.compose.foundation.layout.Row(Modifier.width(300.dp)) {
            Box(Modifier.testTag("rest").weight(1f).height(40.dp))
            mv.obitech.crundi.ui.ds.DsSelect("a", listOf(mv.obitech.crundi.ui.ds.DsOption("a", "iPhone 16 Pro")), {}, Modifier.testTag("pick"), label = "Device", icon = "smartphone", height = 40.dp, iconOnly = true)
        } } }
        val pick = compose.onNodeWithTag("pick").getUnclippedBoundsInRoot()
        val rest = compose.onNodeWithTag("rest").getUnclippedBoundsInRoot()
        assertTrue("${pick.width}", pick.width < 70.dp)
        assertTrue("${rest.width}", rest.width > 230.dp)
    }

    private companion object {
        /** A phone's screen (a Pixel 7), where a dp is 2.625 px: sizes with halves in them can be told apart. */
        const val PHONE = "w411dp-h914dp-420dpi"
    }
}
