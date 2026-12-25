package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.github.takahirom.roborazzi.RobolectricDeviceQualifiers
import com.github.takahirom.roborazzi.captureRoboImage
import mv.obitech.crundi.ui.shell.AppServices
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.CrundiTheme
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.After
import org.junit.Before
import org.junit.runner.RunWith
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * The base of every screenshot test. A phone (Pixel 7: 412 by 915 dp,
 * 420 dpi), drawn on the JVM by Robolectric, saved by Roborazzi.
 *
 *   class ServicesScreens : ScreenshotTest() {
 *       @Test fun list() = shoot("services-list") { ServicesScreen(state = FakeData.services) }
 *   }
 *
 * A picture is the same file on every run: nothing in it comes from the wall
 * clock. The app's own code is given FixedClock.NOW for the time (Robolectric
 * stands in for the system clock in the app's package, the
 * `instrumentedPackages` below), and test data takes its times from
 * FixedClock.NOW too, never from the system clock (FixedClockTest checks).
 *
 * Name images "<area>-<screen>" in lower case with dashes. They are written
 * to app/build/outputs/screens/ and copied to the team's shared folder by
 *   ./gradlew --no-daemon testPlayDebugUnitTest exportScreens -PscreensDir=<shared>/screens
 */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = RobolectricDeviceQualifiers.Pixel7, instrumentedPackages = ["mv.obitech.crundi"])
abstract class ScreenshotTest {
    /** Every picture is drawn at one fixed instant, in one time zone (FixedClock), so it is the same file on every run. */
    @Before
    fun atTheFixedInstant() = FixedClock.set()

    @After
    fun backToThePhonesOwn() = FixedClock.restore()

    /**
     * Draw `content` full screen in the Crundi theme, with test services, and save it.
     * Inspection mode is on for every image: a spinning indicator never lets
     * Robolectric go idle (one cost about 19 minutes), so Spinner and
     * LoadingState draw a still arc under it.
     */
    fun shoot(name: String, services: AppServices = FakeServices.default(), host: Host = Host.None, content: @Composable () -> Unit) {
        require(Regex("^[a-z0-9]+(-[a-z0-9]+)*$").matches(name)) { "Screenshot names are lower-case-with-dashes: $name" }
        captureRoboImage(filePath = "build/outputs/screens/$name.png") { Frame(services, host, content) }
    }

    /** A phone 390 wide, or a wide window of 1280; [tall]: high enough for the whole page. Higher than wide is "port", or the two are swapped. */
    protected fun onPhone(tall: Int = 844) = RuntimeEnvironment.setQualifiers("+w390dp-h${tall}dp-port-420dpi")
    protected fun onWide(tall: Int = 800) = RuntimeEnvironment.setQualifiers("+w1280dp-h${tall}dp-${if (tall > 1280) "port" else "land"}-mdpi")

    /** What every picture is drawn in: the Crundi theme, test services, inspection mode, full screen on the page colour. */
    @Composable
    protected fun Frame(services: AppServices, host: Host, content: @Composable () -> Unit) {
        CrundiTheme {
            CompositionLocalProvider(LocalAppServices provides services, LocalHost provides host, LocalInspectionMode provides true, mv.obitech.crundi.ui.workbench.LocalWorkbenchStore provides mv.obitech.crundi.ui.workbench.WorkbenchStore.memory()) {
                Box(Modifier.fillMaxSize().background(DsColors.Bg0)) { content() }
            }
        }
    }
}
