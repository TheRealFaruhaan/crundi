package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertHeightIsEqualTo
import androidx.compose.ui.test.assertWidthIsEqualTo
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import mv.obitech.crundi.api.model.ApprovalItem
import mv.obitech.crundi.api.model.Approvals
import mv.obitech.crundi.ui.ds.dsFigures
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/** Phase 3, last fix round (UAT 2): F88 to F91. */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], qualifiers = "w900dp-h800dp")
class ChatFix3Test {
    @get:Rule val compose = createComposeRule()

    // ─── F88: a picture's frame keeps its ratio at every width ────────────

    /** As MediaView places it: in the caption's IntrinsicSize.Min column, in a log column [w] wide. */
    private fun frameIn(w: Int, ratio: Float) {
        compose.setContent {
            Box(Modifier.width(w.dp)) {
                Column(Modifier.width(IntrinsicSize.Min)) { Box(Modifier.mediaFrame(ratio).testTag("frame")) }
            }
        }
    }

    @Test fun aWidePictureInA328Column() {
        frameIn(328, 16f / 10f)
        compose.onNodeWithTag("frame").assertWidthIsEqualTo(328.dp).assertHeightIsEqualTo(205.dp)
    }

    @Test fun aWidePictureWithRoomIs360Wide() {
        frameIn(800, 16f / 10f)
        compose.onNodeWithTag("frame").assertWidthIsEqualTo(360.dp).assertHeightIsEqualTo(225.dp)
    }

    @Test fun aTallPictureIs420HighAtMostAndKeepsItsRatio() {
        frameIn(328, 0.5f)
        compose.onNodeWithTag("frame").assertWidthIsEqualTo(210.dp).assertHeightIsEqualTo(420.dp)
    }

    // ─── F89: the cost's figure in mono, its words in Geist ───────────────

    @Test fun figuresInMonoWordsInGeist() {
        val s = dsFigures("\$0.4210 so far")
        assertEquals("\$0.4210 so far", s.text)
        assertEquals(1, s.spanStyles.size)
        val span = s.spanStyles[0]
        assertEquals(0 until 7, span.start until span.end)
        assertEquals(DsType.Figures.fontFamily, span.item.fontFamily)
        assertEquals(0, dsFigures("no figures here").spanStyles.size)
    }

    // ─── F91: the chat item's anatomy ─────────────────────────────────────

    @Test fun theChatItemHasTheHomepoolItemsAnatomy() {
        val st = ApprovalsState(Approvals(listOf(ApprovalItem("p1", source = "chat", title = "Bash: npm publish", project = "atlas", sessionId = "c2")), 1))
        compose.setContent { DsTheme { ApprovalsScreen(st, object : ApprovalsActions {}) } }
        compose.onNodeWithText("Chat").assertIsDisplayed()
        compose.onAllNodesWithText("CHAT").assertCountEquals(0)
        compose.onNodeWithText("Open the chat").assertIsDisplayed()
        compose.onNodeWithText("Dismiss").assertIsDisplayed()
    }
}
