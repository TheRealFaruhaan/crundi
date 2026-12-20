package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsWidgetType
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import com.github.takahirom.roborazzi.captureRoboImage
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.serialization.json.JsonObject
import mv.obitech.crundi.screens.FixedClock
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Every component sample and the four worked examples (scripts/fixtures/native-widgets/), drawn by the Compose
 * renderer at the three width classes, as /dev/style #native-widgets draws them on the web: narrow 390 on a phone,
 * medium 640 and wide 1000 on a tablet. The widget's own box is exactly that wide, on its frame's floor (--bg1 in
 * a cell, --bg2 in a dock, inline card or chip, --bg0 in the tab), at the fixture's now in UTC.
 *
 * Pictures: build/outputs/screens/native-<sample>-<class>.png.
 */
internal object NativeShots {
    val all: List<String> = NativeFixtures.components.map { "components/$it" } + NativeFixtures.examples.map { "examples/$it" }

    fun name(fixture: String, cls: String) = "native-" + fixture.replace("components/", "").replace("examples/", "example-") + "-" + cls

    @Composable
    fun Shot(fixture: String, width: Int, phone: Boolean) {
        val fx = remember(fixture) { NativeFixtures.obj("$fixture.json") }
        val rt = remember(fixture, phone) { NativeFixtures.runtime(fx, phone) }
        CrundiTheme {
            CompositionLocalProvider(LocalInspectionMode provides true) {
                Box(Modifier.testTag("shot").background(DsColors.Bg0).padding(DsDimens.S3)) {
                    NativeBody(fx, rt, width)
                }
            }
        }
    }

    @Composable
    fun NativeBody(fx: JsonObject, rt: NativeRuntime, width: Int) {
        val title = (fx["manifest"] as JsonObject).s("title").orEmpty()
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text("$title · ${rt.context.frame} · $width", style = DsWidgetType.Meta)
            if (rt.context.frame == "chip") Box(Modifier.background(DsColors.Bg1).padding(DsDimens.S2)) { NativeChipFace(rt, NoHost) }
            Box(Modifier.width(width.dp).wrapContentHeight().background(nativeSurface(rt.context.frame))) { NativeWidget(rt, NoHost) }
        }
    }
}

private fun shoot(compose: androidx.compose.ui.test.junit4.ComposeContentTestRule, fixture: String, cls: String, width: Int, phone: Boolean) {
    compose.setContent { NativeShots.Shot(fixture, width, phone) }
    compose.onNodeWithTag("shot").captureRoboImage("build/outputs/screens/${NativeShots.name(fixture, cls)}.png")
}

/** Narrow: 390 on a phone, touch sizes on. */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w420dp-h3000dp-xhdpi", instrumentedPackages = ["mv.obitech.crundi"])
class NativeNarrowScreens(private val fixture: String) {
    @get:Rule val compose = createComposeRule()
    @Before fun clock() = FixedClock.set()
    @After fun back() = FixedClock.restore()

    @Test fun narrow() = shoot(compose, fixture, "narrow", 390, phone = true)

    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun samples(): List<Array<Any>> = NativeShots.all.map { arrayOf(it) }
    }
}

/** Medium 640 and wide 1000, on a tablet. */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w1060dp-h3000dp-hdpi", instrumentedPackages = ["mv.obitech.crundi"])
class NativeWideScreens(private val fixture: String) {
    @get:Rule val compose = createComposeRule()
    @Before fun clock() = FixedClock.set()
    @After fun back() = FixedClock.restore()

    @Test fun medium() = shoot(compose, fixture, "medium", 640, phone = false)
    @Test fun wide() = shoot(compose, fixture, "wide", 1000, phone = false)

    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun samples(): List<Array<Any>> = NativeShots.all.map { arrayOf(it) }
    }
}

/**
 * Nothing drawn while idle (4.13), outside inspection mode: every sample settles (an endless animation never would)
 * and then draws nothing more while ten seconds pass.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w420dp-h3000dp-mdpi", instrumentedPackages = ["mv.obitech.crundi"])
class NativeIdleTest(private val fixture: String) {
    @get:Rule val compose = createComposeRule()
    @Before fun clock() = FixedClock.set()
    @After fun back() = FixedClock.restore()

    @Test fun drawsNothingWhileIdle() {
        val draws = AtomicInteger()
        // A live step's spinner is a running state, not idle: with reduced motion it is still, so the rest is held to the rule.
        if (NativeFixtures.text("$fixture.json").contains("\"live\": true")) {
            val app = androidx.test.core.app.ApplicationProvider.getApplicationContext<android.content.Context>()
            android.provider.Settings.Global.putFloat(app.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 0f)
        }
        val fx = NativeFixtures.obj("$fixture.json")
        val rt = NativeFixtures.runtime(fx, phone = true)
        compose.setContent {
            CrundiTheme {
                Box(Modifier.width(390.dp).drawWithContent { draws.incrementAndGet(); drawContent() }) { NativeShots.NativeBody(fx, rt, 390) }
            }
        }
        compose.waitForIdle()
        val settled = draws.get()
        compose.mainClock.advanceTimeBy(10_000)
        compose.waitForIdle()
        assertEquals("$fixture drew again while idle", settled, draws.get())
    }

    companion object {
        @JvmStatic @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun samples(): List<Array<Any>> = NativeShots.all.map { arrayOf(it) }
    }
}
