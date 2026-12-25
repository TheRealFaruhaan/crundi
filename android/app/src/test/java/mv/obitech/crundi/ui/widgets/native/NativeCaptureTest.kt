package mv.obitech.crundi.ui.widgets.native

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import mv.obitech.crundi.screens.FixedClock
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsFieldError
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * A kept microphone recording as the web's capture row (a play button in the icon's place, name, size, length,
 * remove) and a recorded clip played back in the camera's stage. Pictures: build/outputs/screens/native-mic-kept-*.png
 * and native-camera-clip-narrow.png. The renderer's failure lines with Retry (the small default button with the refresh
 * icon, busy with the spinner and "Retrying…"): native-retry-lines.png.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w1060dp-h3000dp-xhdpi", instrumentedPackages = ["mv.obitech.crundi"])
class NativeCaptureTest {
    @get:Rule val compose = createComposeRule()
    @Before fun clock() = FixedClock.set()
    @After fun back() = FixedClock.restore()

    private val kept = """{"ref":"files/memo/recording.m4a","name":"recording.m4a","size":41230,"mime":"audio/mp4","seconds":7}"""

    private fun micFx(): JsonObject = Json.parseToJsonElement(
        """{"now":"2026-12-19T12:00:00Z","manifest":{"title":"Microphone","slot":"cell","view":{"type":"mic","id":"memo","label":"Voice memo","maxSeconds":60}},"data":{},"store":{"memo":$kept}}""",
    ).jsonObject

    private fun shootMic(width: Int, phone: Boolean, cls: String) {
        val fx = micFx()
        val rt = NativeFixtures.runtime(fx, phone)
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalInspectionMode provides true) {
                    Box(Modifier.testTag("shot").background(DsColors.Bg0).padding(DsDimens.S3)) { NativeShots.NativeBody(fx, rt, width) }
                }
            }
        }
        compose.onNodeWithTag("shot").captureRoboImage("build/outputs/screens/native-mic-kept-$cls.png")
    }

    @Test fun retryLines() {
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalInspectionMode provides true) {
                    Column(Modifier.testTag("shot").width(390.dp).background(DsColors.Bg0).padding(DsDimens.S3), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                        DsAlertLine(DsAlertTone.Bad, NativeWords.couldNotPlay("recording.m4a", "the server cannot be reached"), actionLabel = NativeWords.RETRY, onAction = {})
                        DsAlertLine(DsAlertTone.Bad, NativeWords.downloadFailed("report.csv", "the file is no longer there"), actionLabel = busyLabel(NativeWords.RETRY), onAction = {}, actionBusy = true)
                        DsFieldError(NativeWords.notSaved("the server cannot be reached"), actionLabel = NativeWords.RETRY, onAction = {})
                    }
                }
            }
        }
        compose.onNodeWithText("Retrying…").assertExists()
        compose.onNodeWithTag("shot").captureRoboImage("build/outputs/screens/native-retry-lines.png")
    }

    @Test fun micKeptNarrow() = shootMic(390, phone = true, "narrow")
    @Test fun micKeptWide() = shootMic(640, phone = false, "medium")

    @Test fun keptRecordingIsACaptureRowNotAPlayer() {
        val fx = micFx()
        val rt = NativeFixtures.runtime(fx, phone = true)
        compose.setContent { CrundiTheme { Box(Modifier.width(390.dp)) { NativeWidget(rt, NoHost) } } }
        compose.onNodeWithText("recording.m4a").assertExists()
        // Its length before its size, joined as the web's row joins them.
        compose.onNodeWithText("0:07 · " + Capture.bytesText(41230)).assertExists()
        compose.onNodeWithContentDescription("Remove recording.m4a").assertExists()
        // No position bar: the full player is not drawn for a kept recording.
        compose.onAllNodesWithContentDescription(NativeWords.POSITION).assertCountEquals(0)
        // Play fetches it; a host that cannot reach the server leaves play shown and says so, with Retry.
        compose.onNodeWithContentDescription(NativeWords.PLAY).performClick()
        compose.waitForIdle()
        compose.onNodeWithText(NativeWords.couldNotPlay("recording.m4a", "the server cannot be reached")).assertExists()
        compose.onNodeWithText(NativeWords.RETRY).assertExists()
        compose.onNodeWithContentDescription(NativeWords.PLAY).assertExists()
    }

    @Test fun keptRecordingDrawsNothingWhileIdle() {
        val draws = AtomicInteger()
        val fx = micFx()
        val rt = NativeFixtures.runtime(fx, phone = true)
        compose.setContent { CrundiTheme { Box(Modifier.width(390.dp).drawWithContent { draws.incrementAndGet(); drawContent() }) { NativeWidget(rt, NoHost) } } }
        compose.waitForIdle()
        val settled = draws.get()
        compose.mainClock.advanceTimeBy(10_000)
        compose.waitForIdle()
        assertEquals(settled, draws.get())
    }

    @Test fun clipStageNarrow() {
        val fx = micFx()
        val rt = NativeFixtures.runtime(fx, phone = true)
        compose.setContent {
            CrundiTheme {
                CompositionLocalProvider(LocalInspectionMode provides true, LocalNativeRt provides rt) {
                    Box(Modifier.testTag("shot").width(390.dp).background(DsColors.Bg1).padding(DsDimens.S3)) {
                        NClipPlayback("/nowhere/video.mp4", 12, Modifier.fillMaxWidth().aspectRatio(4f / 3f).background(DsColors.Bg0)) { play, time ->
                            Box(Modifier.fillMaxSize()) {
                                androidx.compose.foundation.layout.Row(Modifier.align(Alignment.BottomCenter).padding(DsDimens.S3)) { play(); time() }
                            }
                        }
                    }
                }
            }
        }
        compose.onNodeWithContentDescription(NativeWords.PLAY).assertExists()
        compose.onNodeWithText("0:00 / 0:12").assertExists()
        compose.onNodeWithTag("shot").captureRoboImage("build/outputs/screens/native-camera-clip-narrow.png")
    }

    @Test fun aClipCoversTheStage() {
        // A 640x480 clip in a 4:3 stage fills it; a 16:9 clip is cropped at its sides, a portrait one at top and bottom.
        assertEquals(400 to 300, coverSize(400, 300, 640, 480))
        assertEquals(533 to 300, coverSize(400, 300, 1280, 720))
        assertEquals(400 to 711, coverSize(400, 300, 720, 1280))
        assertEquals(400 to 300, coverSize(400, 300, 0, 0))
    }

    @Test fun oneSoundAWidget() {
        val s = NativeSound()
        var a = 0; var b = 0
        val first: () -> Unit = { a++ }
        val second: () -> Unit = { b++ }
        s.claim(first)
        assertSame(first, s.stopPlayer)
        assertEquals(0, a)
        s.claim(second)
        assertEquals(1, a); assertSame(second, s.stopPlayer)
        s.drop(first)
        assertSame(second, s.stopPlayer)
        s.drop(second)
        assertNull(s.stopPlayer)
        s.stop()
        assertTrue(a == 1 && b == 0)
    }
}
