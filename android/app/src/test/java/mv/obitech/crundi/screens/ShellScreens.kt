package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.icons.CrundiIcon
import mv.obitech.crundi.ui.icons.CrundiIcons
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.CrundiApp
import mv.obitech.crundi.ui.shell.Host
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.shell.ShellSheet
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Test

/** The frame round the app, and the design system's pieces on their own. */
class ShellScreens : ScreenshotTest() {
    /** Every area through the real NavHost, as the person sees it after tapping its tab. */
    @Test
    fun everyArea() {
        // The Workbench (the tab the app opens on) is shot live in WorkbenchScreens, so its panes have loaded;
        // the tabs that show what the live state says are drawn at rest in ShellLiveScreens.
        for (a in Area.entries.filter { it.tab && it != Area.Workbench && it !in ShellLiveScreens.areas }) shoot("shell-${a.key}") {
            CrundiApp(services = FakeServices.default(), host = Host.None, openRoute = if (a == Area.Workbench) null else a.key)
        }
    }

    /** The phone's project sheet, where today's drawer was (the phase 2 shell's own pictures are in Shell2Screens). */
    @Test
    fun drawer() = shoot("shell-drawer") {
        ShellScaffold(
            data = FakeServices.shellData,
            current = Area.Workbench,
            showChrome = true,
            callbacks = ShellCallbacks(),
            startSheet = ShellSheet.Projects,
        ) { DsEmpty("Workbench", icon = "terminal") }
    }

    @Test
    fun icons() = shoot("design-icons") {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(12.dp)) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                for (n in CrundiIcons.names.sorted()) {
                    Column(Modifier.width(74.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        CrundiIcon(n, size = 22.dp, tint = DsColors.T1)
                        Text(n, style = DsType.Meta, maxLines = 1)
                    }
                }
            }
        }
    }
}
