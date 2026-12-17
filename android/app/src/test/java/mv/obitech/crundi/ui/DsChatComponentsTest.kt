package mv.obitech.crundi.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeRight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.ChatIcon
import mv.obitech.crundi.ui.ds.DS_SHEET_GRAB
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsChatIcon
import mv.obitech.crundi.ui.ds.DsComposerField
import mv.obitech.crundi.ui.ds.DsContext
import mv.obitech.crundi.ui.ds.DsContextMeter
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.ds.DsPullHint
import mv.obitech.crundi.ui.ds.DsRecorder
import mv.obitech.crundi.ui.ds.DsRow2
import mv.obitech.crundi.ui.ds.DsSendKeyToggle
import mv.obitech.crundi.ui.ds.DsSheetNote
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSeparator
import mv.obitech.crundi.ui.ds.DsWaitLine
import mv.obitech.crundi.ui.ds.dsCodeSpans
import mv.obitech.crundi.ui.ds.dsRecTime
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * The chat panel's shared pieces (build spec 3, 1.1) as a finger and a screen
 * reader meet them: what each says, what a press does, their sizes. How they
 * look is in the ds-chat-* pictures (DsScreens).
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class DsChatComponentsTest {
    @get:Rule val compose = createComposeRule()

    @Test fun aTwoLineRowOpensAndItsActionIsASeparateControl() {
        val seen = ArrayList<String>()
        compose.setContent {
            DsTheme {
                DsRow2("Explore", { seen += "open" }, Modifier.testTag("row"), sub = "Reading README.md", time = "0:42", action = { DsIconButton("x", "Dismiss", { seen += "dismiss" }, row = true) })
            }
        }
        compose.onNodeWithText("Explore").assertExists()
        compose.onNodeWithText("Reading README.md").assertExists()
        compose.onNodeWithText("0:42").assertExists()
        compose.onNodeWithText("Explore").performClick()
        compose.onNodeWithContentDescription("Dismiss").performClick()
        compose.runOnIdle { assertEquals(listOf("open", "dismiss"), seen) }
        // 56 on a phone (Robolectric's screen is one).
        assertEquals(DsDimens.Row2HPhone, compose.onNodeWithTag("row").getUnclippedBoundsInRoot().height)
    }

    @Test fun aSheetOfChoicesTicksTheChosenRowAndKeepsTheColumnOnTheOthers() {
        var chosen by mutableStateOf("default")
        compose.setContent {
            DsTheme {
                Column {
                    DsSheetRow(null, "Manual", { chosen = "default" }, Modifier.testTag("manual"), description = "Asks before edits and most commands", ticked = chosen == "default")
                    DsSheetRow(null, "Plan", { chosen = "plan" }, Modifier.testTag("plan"), description = "Explores and presents a plan before editing", ticked = chosen == "plan")
                    DsSheetSeparator()
                    DsSheetRow(null, "Bypass checks", { chosen = "bypass" }, description = "Claude Code refuses it while Crundi runs as root", ticked = false, unavailable = true)
                    DsSheetNote("Changing the model re-reads the whole conversation once")
                }
            }
        }
        compose.onNodeWithTag("manual").assertIsSelected()
        compose.onNodeWithTag("plan").assertIsNotSelected().performClick()
        compose.onNodeWithTag("plan").assertIsSelected()
        compose.onNodeWithText("Bypass checks").performClick()
        compose.runOnIdle { assertEquals("plan", chosen) }
        assertEquals(DsDimens.SheetRow2H, compose.onNodeWithTag("manual").getUnclippedBoundsInRoot().height)
        compose.onNodeWithText("Changing the model re-reads the whole conversation once").assertExists()
    }

    @Test fun onAPhoneAPopoverIsASheetWithItsHeadAction() {
        var open by mutableStateOf(true)
        var dismissedAll = false
        compose.setContent {
            DsTheme {
                DsPopover(open, { open = false }, "Agents", description = "2 running, 1 finished", note = "A finished agent leaves this list after 5 minutes.",
                    headAction = { DsButton("Dismiss all", { dismissedAll = true }, small = true) }) {
                    DsRow2("Explore", {})
                }
            }
        }
        compose.onNodeWithTag(DS_SHEET_GRAB, useUnmergedTree = true).assertExists()
        compose.onNodeWithText("Agents").assertExists()
        compose.onNodeWithText("2 running, 1 finished").assertExists()
        compose.onNodeWithText("Dismiss all").performClick()
        compose.onNodeWithText("A finished agent leaves this list after 5 minutes.").assertExists()
        compose.runOnIdle { assertTrue(dismissedAll) }
    }

    @Test @Config(qualifiers = "w1024dp-h768dp")
    fun onAWideScreenAPopoverFloatsAndCloses() {
        var open by mutableStateOf(true)
        compose.setContent {
            DsTheme {
                DsPopover(open, { open = false }, "Commands", description = "1 running") { DsRow2("npm run build", {}) }
            }
        }
        compose.onNodeWithText("Commands").assertExists()
        compose.onNodeWithTag(DS_SHEET_GRAB, useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithText("npm run build").assertExists()
        compose.runOnIdle { open = false }
        compose.onNodeWithText("Commands").assertDoesNotExist()
    }

    @Test fun theContextMeterSaysItsFiguresAsTheWebDoes() {
        assertEquals("136.0k", DsContext.used(136_000))
        assertEquals("850", DsContext.used(850))
        assertEquals("1.2M", DsContext.used(1_234_000))
        assertEquals("1M", DsContext.size(1_000_000))
        assertEquals("400k", DsContext.size(400_000))
        assertEquals("1.5M", DsContext.size(1_500_000))
        assertEquals("Context: 136.0k of 1M, auto-compact at 400k", DsContext.title(136_000, 1_000_000, 400_000))
        assertEquals("Context: 136.0k", DsContext.title(136_000, 0, 0))
        compose.setContent {
            DsTheme {
                Column {
                    DsContextMeter(136_000, 1_000_000, 400_000, Modifier.testTag("bar"))
                    DsContextMeter(136_000, 1_000_000, 400_000, Modifier.testTag("long"), long = true)
                    DsContextMeter(5_000, 0, 0, Modifier.testTag("alone"))
                }
            }
        }
        compose.onNodeWithTag("bar").assert(SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf("Context: 136.0k of 1M, auto-compact at 400k")))
        compose.onNodeWithTag("long").assert(SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf("Context: 136.0k of 1M, auto-compact at 400k")))
        compose.onNodeWithContentDescription("Context: 5.0k").assertExists()
        // The bar and its figure: the long one's bar is 8 wider.
        val short = compose.onNodeWithTag("bar").getUnclippedBoundsInRoot()
        val long = compose.onNodeWithTag("long").getUnclippedBoundsInRoot()
        assertTrue(long.right - long.left > short.right - short.left)
    }

    @Test fun theSendKeyToggleSwapsTheKey() {
        var enter by mutableStateOf(true)
        compose.setContent { DsTheme { DsSendKeyToggle(enter, { enter = !enter }) } }
        compose.onNodeWithContentDescription("Enter sends").assertIsOn().performClick()
        compose.onNodeWithContentDescription("Ctrl Enter sends").assertIsOff()
        compose.runOnIdle { assertEquals(false, enter) }
    }

    @Test fun theWaitLineSetsCodeInMonoAndGoesWhereItWaits() {
        val words = "Waiting for you: allow `npm test`"
        val a = dsCodeSpans(words)
        assertEquals("Waiting for you: allow npm test", a.text)
        assertEquals(1, a.spanStyles.size)
        assertEquals(DsType.Mono, a.spanStyles[0].item.fontFamily)
        assertEquals("npm test", a.text.substring(a.spanStyles[0].start, a.spanStyles[0].end))
        // An unclosed backtick is kept as it is.
        assertEquals("a `b", dsCodeSpans("a `b").text)
        var pressed = 0
        compose.setContent { DsTheme { DsWaitLine(words, { pressed++ }) } }
        compose.onNodeWithContentDescription("Waiting for you: allow npm test").performClick()
        compose.runOnIdle { assertEquals(1, pressed) }
    }

    @Test fun theAlertLineClosesWithItsXOrASwipeAndRetries() {
        val seen = ArrayList<String>()
        compose.setContent {
            DsTheme {
                DsAlertLine("Could not upload Screenshot.jpg: the server had a problem (520). Try again", { seen += "dismiss" }, Modifier.testTag("alert"), actionLabel = "Retry", onAction = { seen += "retry" })
            }
        }
        compose.onNodeWithText("Retry").performClick()
        compose.onNodeWithContentDescription("Dismiss").performClick()
        compose.onNodeWithTag("alert").performTouchInput { swipeRight() }
        compose.runOnIdle { assertEquals(listOf("retry", "dismiss", "dismiss"), seen) }
    }

    @Test fun thePullHintTheRecorderAndTheChatIcon() {
        assertEquals("0:07", dsRecTime(7))
        assertEquals("12:40", dsRecTime(760))
        val seen = ArrayList<String>()
        compose.setContent {
            DsTheme {
                Column {
                    DsPullHint(.5f)
                    DsRecorder(65, listOf(.2f, .9f, .4f), "so the plan is", { seen += "cancel" }, { seen += "done" })
                    DsChatIcon(ChatIcon("terminal"), Modifier.testTag("icon"))
                    DsChatIcon(null, Modifier.testTag("none"))
                    DsChatIcon(ChatIcon(""), Modifier.testTag("empty"))
                }
            }
        }
        compose.onNodeWithText("Pull up for side chat").assertExists()
        compose.onNodeWithText("1:05").assertExists()
        compose.onNodeWithText("so the plan is").assertExists()
        compose.onNodeWithText("Cancel").performClick()
        compose.onNodeWithText("Done").performClick()
        compose.runOnIdle { assertEquals(listOf("cancel", "done"), seen) }
        compose.onNodeWithTag("icon", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("none", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithTag("empty", useUnmergedTree = true).assertDoesNotExist()
        assertEquals(13.dp, DsDimens.ChatIconSm)
    }

    @Test fun theComposerOverAStateShowsItsPlaceholder() {
        compose.setContent {
            DsTheme {
                val state = rememberTextFieldState()
                DsComposerField(state, placeholder = "Message Claude", onImages = {})
            }
        }
        compose.onNodeWithText("Message Claude").assertExists()
    }
}
