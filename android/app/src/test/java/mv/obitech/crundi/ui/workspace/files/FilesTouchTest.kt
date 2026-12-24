package mv.obitech.crundi.ui.workspace.files

import androidx.activity.ComponentActivity
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.test.MouseButton
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performMouseInput
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.withKeyDown
import androidx.compose.ui.test.click
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.workspace.files.FakeFiles.Companion.SEATS
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** What a finger, a mouse, a keyboard and Back do in the Files tab. */
@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w390dp-h844dp-xhdpi")
class FilesTouchTest {
    @get:Rule val rule = createAndroidComposeRule<ComponentActivity>()
    private val port = FakeFiles()
    private val s = FilesStore(port, CoroutineScope(SupervisorJob() + Dispatchers.Unconfined), "harbour").apply { canRename = true; showTree(false); go(SEATS) }
    private fun phone() = rule.setContent { DsTheme { FilesTab(s, phone = true) } }
    private fun wide() = rule.setContent { DsTheme { FilesTab(s, phone = false) } }
    private fun row(name: String) = rule.onNodeWithText(name)
    private fun back() { rule.runOnUiThread { rule.activity.onBackPressedDispatcher.onBackPressed() }; rule.waitForIdle() }

    private fun hold(name: String) {
        val at = row(name).fetchSemanticsNode().boundsInRoot.center
        rule.onRoot().performTouchInput { down(at) }; rule.mainClock.advanceTimeBy(700); rule.waitForIdle()
        rule.onRoot().performTouchInput { moveBy(Offset(1f, 1f)); up() }; rule.waitForIdle()
    }

    @Test fun aHoldOpensTheMenuAndSelectGoesOn() {
        phone()
        hold("hold.js")
        rule.runOnIdle { assertEquals("hold.js", s.menu?.title); assertFalse(s.picking); assertNull("a hold is not a tap as well", s.doc) }
        rule.onNodeWithText("Select").performClick()
        rule.runOnIdle { assertTrue(s.picking); assertEquals(listOf("$SEATS/hold.js"), s.chosen) }
        row("map.js").performClick(); rule.runOnIdle { assertEquals(2, s.chosen.size) }
        rule.onNodeWithText("2 selected").assertIsDisplayed()
        hold("map.js"); rule.runOnIdle { assertEquals("2 selected", s.menu?.title); assertEquals(2, s.chosen.size); s.menu = null }
        row("map.js").performClick(); rule.runOnIdle { assertEquals(listOf("$SEATS/hold.js"), s.chosen) }
        back(); rule.runOnIdle { assertFalse(s.picking); assertTrue(s.chosen.isEmpty()) }
    }

    @Test fun heldAndMovedOntoAFolderAsks() {
        phone()
        val to = row("fixtures").fetchSemanticsNode().boundsInRoot.center
        val from = row("hold.js").fetchSemanticsNode().boundsInRoot.center
        rule.onRoot().performTouchInput { down(from) }; rule.mainClock.advanceTimeBy(700); rule.waitForIdle()
        for (i in 1..6) { rule.onRoot().performTouchInput { moveTo(from + (to - from) * (i / 6f)) }; rule.waitForIdle() }
        rule.onRoot().performTouchInput { up() }
        rule.runOnIdle { assertFalse("it was a drag, not a choice", s.picking); assertEquals("at", s.menu?.anchor); assertEquals(listOf("Move to \u201cfixtures\u201d", "Copy to \u201cfixtures\u201d"), s.menu?.items?.map { it.title }) }
        rule.onNodeWithText("Move to \u201cfixtures\u201d").performClick()
        rule.runOnIdle { assertTrue("$SEATS/fixtures/hold.js" in port.disk) }
    }

    @Test fun openEditSaveAndBack() {
        phone()
        row("hold.js").performClick()
        rule.onNodeWithContentDescription("Edit").performClick(); rule.waitForIdle()
        rule.onNode(hasSetTextAction()).performTextInput("// new\n")
        rule.runOnIdle { assertTrue(s.doc!!.dirty) }
        back(); rule.runOnIdle { assertEquals("Discard your changes?", s.question?.spec?.title); s.answer(false) }
        rule.onNodeWithText("Save").performClick()
        rule.runOnIdle { assertTrue(port.disk["$SEATS/hold.js"]!!.startsWith("// new\n")) }
        back(); rule.runOnIdle { assertNull(s.doc); assertFalse(s.showing) }
    }

    /** The band's Close asks too: the text on the screen is the only copy there is. */
    @Test fun closingAFileDeletedOnDiskAsksBeforeItsTextIsLost() {
        phone()
        row("hold.js").performClick()
        rule.onNodeWithContentDescription("Edit").performClick(); rule.waitForIdle()
        rule.onNode(hasSetTextAction()).performTextInput("// kept\n")
        rule.runOnIdle { port.disk.remove("$SEATS/hold.js"); s.recheck(s.doc!!) }
        rule.onNodeWithText("hold.js is no longer on disk").assertIsDisplayed()
        rule.onNodeWithText("Close").performClick()
        rule.onNodeWithText("Discard your changes?").assertIsDisplayed()
        rule.onNodeWithText("Cancel").performClick()
        rule.runOnIdle { assertTrue(s.doc!!.dirty && s.doc!!.text.text.startsWith("// kept\n")) }
        rule.onNodeWithText("Close").performClick(); rule.onNodeWithText("Discard").performClick()
        rule.runOnIdle { assertTrue(s.docs.isEmpty()); assertFalse("$SEATS/hold.js" in port.disk) }
    }

    @Test fun theMenuIsASheetAndMakesAFolder() {
        phone()
        rule.onNodeWithContentDescription("New file or folder").performClick()
        rule.onNodeWithText("New folder").performClick(); rule.waitForIdle()
        rule.onNode(hasSetTextAction() and androidx.compose.ui.test.isFocused()).performTextInput("decks")
        rule.onNodeWithText("Create").performClick()
        rule.runOnIdle { assertTrue("$SEATS/decks" in port.disk); assertNull(s.naming) }
    }

    @Config(sdk = [35], qualifiers = "w1000dp-h700dp-xhdpi")
    @Test fun aMouseChoosesAndADoubleClickOpens() {
        wide()
        row("hold.js").performMouseInput { click() }
        rule.runOnIdle { assertEquals(listOf("$SEATS/hold.js"), s.chosen); assertNull(s.doc) }
        row("map.js").performMouseInput { moveTo(center); press(MouseButton.Secondary); release(MouseButton.Secondary) }
        rule.runOnIdle { assertEquals("map.js", s.menu?.title); assertEquals(listOf("$SEATS/map.js"), s.chosen); s.menu = null }
        row("map.js").performMouseInput { click(); advanceEventTime(80); click() }
        rule.runOnIdle { assertEquals("$SEATS/map.js", s.doc?.path) }
    }

    @Config(sdk = [35], qualifiers = "w1000dp-h700dp-xhdpi")
    @Test fun keys() {
        wide()
        row("hold.js").performMouseInput { click() }; rule.waitForIdle()
        fun key(k: Key) { rule.onNode(androidx.compose.ui.test.isFocused()).performKeyInput { pressKey(k) }; rule.waitForIdle() }
        key(Key.DirectionDown); rule.runOnIdle { assertEquals("$SEATS/hold.test.js", s.at) }
        rule.onNode(androidx.compose.ui.test.isFocused()).performKeyInput { withKeyDown(Key.ShiftLeft) { pressKey(Key.DirectionDown) } }
        rule.runOnIdle { assertEquals(2, s.chosen.size) }
        key(Key.Escape); rule.runOnIdle { assertTrue(s.chosen.isEmpty()) }
        key(Key.F2); rule.runOnIdle { assertEquals("Rename holds.log", s.naming?.title); s.naming = null }
        rule.runOnIdle { s.openFile("$SEATS/hold.js"); s.doc!!.wantsFocus = true }; rule.waitForIdle()
        rule.onNode(hasSetTextAction() and androidx.compose.ui.test.isFocused()).performTextInput("x"); rule.waitForIdle()
        rule.onNode(androidx.compose.ui.test.isFocused()).performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.S) } }
        rule.runOnIdle { assertTrue(port.disk["$SEATS/hold.js"]!!.startsWith("x")); assertFalse(s.doc!!.dirty) }
        rule.onNode(androidx.compose.ui.test.isFocused()).performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.F) } }
        rule.runOnIdle { assertEquals(FindState(), s.doc!!.find) }
    }

    @Test fun onlyTheCaretMovesTheText() {
        phone()
        row("hold.js").performClick(); rule.waitForIdle()
        fun caret(after: String) {
            rule.runOnIdle { val d = s.doc!!; val t = d.text.text; d.text = TextFieldValue(t, TextRange(t.indexOf(after) + after.length)); s.edit(d) }
            rule.waitForIdle()
        }
        caret("HOLD_MINUTES = 10;"); rule.onNode(hasSetTextAction()).performTextInput("0"); rule.waitForIdle()
        rule.runOnIdle { assertTrue("10;0" in s.doc!!.text.text); assertEquals("the caret was in sight", 0, s.doc!!.across.value) }
        // The end of the longest line is not: typing there brings it.
        caret("this.until = until; }"); rule.onNode(hasSetTextAction()).performTextInput(" //"); rule.waitForIdle()
        rule.runOnIdle { assertTrue(s.doc!!.across.value > 0) }
        caret("const MINUTE"); rule.runOnIdle { assertEquals("and back to the line's start", 0, s.doc!!.across.value) }
    }
}
