package mv.obitech.crundi.screens

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.Mosaic
import mv.obitech.crundi.ui.workbench.PaneKind
import mv.obitech.crundi.ui.workbench.PaneView
import mv.obitech.crundi.ui.workbench.WbCell
import mv.obitech.crundi.ui.workbench.WorkbenchActions
import mv.obitech.crundi.ui.workbench.WorkbenchScreen
import mv.obitech.crundi.ui.workbench.WorkbenchUi
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * UAT round 1 (F250, F251, F256), pictured: the strip's "Empty pane" chip on the phone, and the narrow tablet fit
 * at 700, where only the columns that can have 360 are in view and the strip brings the others in; at 1100 every
 * column shows and there is no strip.
 */
class Uat1NarrowScreens : ScreenshotTest() {
    private val files = PaneView("w:f", PaneKind.Files, "Files", cell = WbCell("f", PaneKind.Files))
    private val git = PaneView("w:g", PaneKind.Git, "Git", cell = WbCell("g", PaneKind.Git))
    private val kanban = PaneView("w:k", PaneKind.Kanban, "Kanban", cell = WbCell("k", PaneKind.Kanban))
    private val panes = listOf(files, git, kanban).associateBy { it.key }
    private fun row(vararg keys: String?) = Mosaic.split(Mosaic.Dir.Row, keys.map { Mosaic.leaf(it) })

    private fun bench(name: String, tree: Mosaic) = shoot(name) {
        WorkbenchScreen(WorkbenchUi("crundi", tree, panes, focused = files.key), WorkbenchActions.None) { v ->
            Text("The " + v.title + " panel's body", style = DsType.Body, modifier = Modifier.fillMaxSize().padding(16.dp))
        }
    }

    @Test fun stripEmptyPane() = bench("uat1-strip-empty-pane", row(files.key, null))
    @Test @Config(qualifiers = "+w700dp-h1000dp") fun narrowTwo() = bench("uat1-700-two-columns-tablet", row(files.key, git.key))
    @Test @Config(qualifiers = "+w700dp-h1000dp") fun narrowThree() = bench("uat1-700-three-columns-tablet", row(files.key, git.key, kanban.key))
    @Test @Config(qualifiers = "+w700dp-h1000dp") fun narrowEmpty() = bench("uat1-700-empty-pane-tablet", row(files.key, null))
    @Test @Config(qualifiers = "+w1100dp-h800dp") fun wideTwo() = bench("uat1-1100-two-columns-tablet", row(files.key, git.key))
}
