package mv.obitech.crundi.screens

import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.CrundiApp
import mv.obitech.crundi.ui.shell.Host
import org.junit.Test

/**
 * The whole app on the tabs whose screens show what the live state says. The
 * state comes from the event stream on a thread of its own, so these are
 * drawn at rest (RestingScreenshotTest), when the stream's first frame has
 * reached the app. ShellScreens draws every other tab with shoot(), at once:
 * those were drawn with the stream held back three seconds and came out the
 * same file, these did not (Info lost its PROJECT and STATUS cards).
 */
class ShellLiveScreens : RestingScreenshotTest() {
    @Test
    fun everyLiveArea() {
        for (a in areas) {
            val server = CountingTransport(FakeApi.transport())
            val s = FakeServices.default(FakeServices.shellData, server)
            shootAtRest("shell-${a.key}", s, server) { CrundiApp(services = s, host = Host.None, openRoute = a.key) }
        }
    }

    companion object {
        /** The tabs drawn here and left out of ShellScreens.everyArea. */
        val areas = listOf(Area.Info)
    }
}
