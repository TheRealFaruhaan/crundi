package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeLeft
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import mv.obitech.crundi.ui.components.LocalOwnScrollGuard
import mv.obitech.crundi.ui.components.ownScrollBox
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config

/**
 * Issue 4a (owner's try), with real touches: only the transcript itself
 * starts the pull up; a drag that begins in a code block (scrolling across)
 * or a tool's output (scrolling up and down) never does, nor a sideways pan.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35])
class PullGuardTest {
    @get:Rule val compose = createComposeRule()

    private var asked = 0

    private fun log() {
        val pull = ChatPullUp(40f, atEnd = { true }, enabled = { true }, onFull = {}, onAsk = { asked++ }, still = { true })
        compose.setContent {
            Box(Modifier.fillMaxSize().chatPullWatch(pull)) {
                CompositionLocalProvider(LocalOwnScrollGuard provides pull) {
                    LazyColumn(Modifier.fillMaxSize().nestedScroll(pull).testTag("log")) {
                        item { Box(Modifier.fillMaxWidth().height(120.dp).testTag("words")) }
                        item {
                            Box(Modifier.fillMaxWidth().height(120.dp).ownScrollBox().horizontalScroll(rememberScrollState()).testTag("code")) {
                                Box(Modifier.width(2000.dp).height(120.dp))
                            }
                        }
                        item {
                            Column(Modifier.fillMaxWidth().height(120.dp).ownScrollBox().verticalScroll(rememberScrollState()).testTag("output")) {
                                Box(Modifier.fillMaxWidth().height(400.dp))
                            }
                        }
                    }
                }
            }
        }
    }

    @Test fun theTranscriptPulls() {
        log()
        compose.onNodeWithTag("words").performTouchInput { swipeUp(startY = bottom - 1f, endY = top, durationMillis = 400) }
        compose.waitForIdle()
        assertEquals(1, asked)
    }

    @Test fun aCodeBlockNeverPulls() {
        log()
        compose.onNodeWithTag("code").performTouchInput { swipeUp(startY = bottom - 1f, endY = top - 200f, durationMillis = 400) }
        compose.waitForIdle()
        assertEquals(0, asked)
    }

    @Test fun aToolsOutputNeverPulls() {
        log()
        // Up past the output's own end: what it leaves over goes on up the chain, and still no pull.
        compose.onNodeWithTag("output").performTouchInput { swipeUp(startY = bottom - 1f, endY = top - 600f, durationMillis = 400) }
        compose.onNodeWithTag("output").performTouchInput { swipeUp(startY = bottom - 1f, endY = top - 600f, durationMillis = 400) }
        compose.waitForIdle()
        assertEquals(0, asked)
    }

    @Test fun aSidewaysPanNeverPulls() {
        log()
        compose.onNodeWithTag("words").performTouchInput {
            down(centerRight)
            for (i in 1..20) moveBy(androidx.compose.ui.geometry.Offset(-30f, -6f))
            up()
        }
        compose.waitForIdle()
        assertEquals(0, asked)
    }
}
