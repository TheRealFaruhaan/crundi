package mv.obitech.crundi.screens

import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.ui.shell.CrundiApp
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.voice.CruUnread
import org.junit.After
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Phase 5, Android 1 (build spec 3.1 to 3.3): the mark with Cru's unread dot, open and floating; Cru floating
 * from the mark on a tablet, docked as a column at the right edge, and docked by choice but floating where the
 * workbench would keep under 420 (the dock button unavailable). The screen inside is Android 2's CruScreen.
 */
class CruHostScreens : ScreenshotTest() {
    @After fun noUnread() = CruUnread.set(0)

    private fun app(name: String, open: Boolean = false, dock: Boolean? = null, unread: Int = 0) {
        CruUnread.set(unread)
        // A server with the voice assistant and its unread count (an older one has neither, and the mark is the logo).
        val d = FakeServices.shellData.let { it.copy(capabilities = it.capabilities + VoiceApi.CAPABILITY + VoiceApi.UNREAD) }
        shoot(name, services = FakeServices.default(d)) { CrundiApp(services = FakeServices.default(d), host = Host.None, cruOpenAtStart = open, cruDockAtStart = dock) }
    }

    @Test fun markUnreadPhone() = app("p5-a1-mark-unread", unread = 3)
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun markUnreadTablet() = app("p5-a1-mark-unread-tablet", unread = 3)
    @Test @Config(qualifiers = "+w1000dp-h800dp") fun floatTablet() = app("p5-a1-cru-float-tablet", open = true, dock = false, unread = 2)
    @Test @Config(qualifiers = "+w1440dp-h900dp") fun dockTablet() = app("p5-a1-cru-dock-tablet", open = true, dock = true)
    @Test @Config(qualifiers = "+w800dp-h1280dp") fun dockNarrowTablet() = app("p5-a1-cru-dock-narrow-tablet", open = true, dock = true)
    @Test @Config(qualifiers = "+w641dp-h1000dp") fun float641() = app("p5-a1-cru-float-641-tablet", open = true, dock = false)
}
