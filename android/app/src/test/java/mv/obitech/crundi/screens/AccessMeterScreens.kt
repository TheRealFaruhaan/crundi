package mv.obitech.crundi.screens

import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.shell.AccessGlance
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellScaffold
import org.junit.Test
import org.robolectric.annotation.Config

/** A collaborator's top bar: their Access meter in the place of the account's two. */
class AccessMeterScreens : ScreenshotTest() {
    private val day = 86_400_000L
    private val access = AccessGlance(endsAt = FixedClock.NOW + 3 * day + 10 * 3_600_000L + 1_800_000L, startedAt = FixedClock.NOW - 4 * day, used = 3_900_000, limit = 5_000_000)

    private fun bar(name: String, access: AccessGlance?) = shoot(name) {
        ShellScaffold(
            data = FakeServices.shellData.copy(usage = null, telegram = null, approvals = 0, chips = emptyList(), collaborator = true, access = access),
            current = Area.Kanban, showChrome = true, callbacks = ShellCallbacks(),
        ) { DsEmpty("Kanban", icon = "columns") }
    }

    @Test @Config(qualifiers = "+w390dp-h700dp") fun phone() = bar("shell-access-390", access)
    @Test @Config(qualifiers = "+w390dp-h700dp") fun phoneNoLimit() = bar("shell-access-no-limit-390", access.copy(used = 0, limit = 0))
    @Test @Config(qualifiers = "+w1280dp-h700dp") fun wide() = bar("shell-access-1280", access)
    @Test @Config(qualifiers = "+w1280dp-h700dp") fun wideNoLimit() = bar("shell-access-no-limit-1280", access.copy(used = 0, limit = 0))
}
