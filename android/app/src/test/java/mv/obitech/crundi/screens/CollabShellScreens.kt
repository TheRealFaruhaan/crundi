package mv.obitech.crundi.screens

import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.operations.SettingsKnow
import mv.obitech.crundi.ui.operations.SettingsScreen
import mv.obitech.crundi.ui.shell.AccessGlance
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.shell.ShellSheet
import org.junit.Test

/** F52: what a collaborator is offered, as the web (COLLAB_HIDDEN_TABS): their tabs with More open at 390, at 1280, and their Settings. */
class CollabShellScreens : ScreenshotTest() {
    private val data = FakeServices.shellData.copy(collaborator = true, approvals = 2, access = AccessGlance(endsAt = FixedClock.NOW + 2 * 86_400_000L, startedAt = FixedClock.NOW - 86_400_000L, used = 1_000, limit = 4_000))

    private fun shell(name: String, sheet: ShellSheet? = null) = shoot(name, services = FakeServices.default(data)) {
        ShellScaffold(data, Area.Workbench, showChrome = true, callbacks = ShellCallbacks(onVoice = if (data.cruOffered) ({}) else null), startSheet = sheet) {
            DsEmpty("The workbench", icon = "terminal", body = "Its panels are drawn in the workbench's own pictures.")
        }
    }

    @Test fun more390() { onPhone(); shell("collab-more-390", ShellSheet.More) }
    @Test fun tabs1280() { onWide(); shell("collab-tabs-1280") }
    @Test fun settings390() { onPhone(); shoot("collab-settings-390") { SettingsScreen(SettingsKnow(collaborator = true)) } }
}
