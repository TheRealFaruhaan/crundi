package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.api.model.WidgetDoc
import mv.obitech.crundi.api.model.WidgetVersion
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.panels.ChipsPopoverCard
import mv.obitech.crundi.ui.panels.DELETE_WORDS
import mv.obitech.crundi.ui.panels.DeleteWidgetButtons
import mv.obitech.crundi.ui.panels.deleteTitle
import mv.obitech.crundi.ui.panels.DockMore
import mv.obitech.crundi.ui.panels.InlineMore
import mv.obitech.crundi.ui.panels.WithPanelDock
import mv.obitech.crundi.ui.panels.WidgetFaceChip
import mv.obitech.crundi.ui.panels.WidgetMoveSheetRows
import mv.obitech.crundi.ui.panels.WidgetMoveMenuItems
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.panels.InlineWidgetCard
import mv.obitech.crundi.ui.panels.LocalWidgetLists
import mv.obitech.crundi.ui.panels.WidgetListStore
import mv.obitech.crundi.ui.panels.PanelDock
import mv.obitech.crundi.ui.panels.PanelFrame
import mv.obitech.crundi.ui.panels.PanelPane
import mv.obitech.crundi.ui.panels.PanelPicker
import mv.obitech.crundi.ui.panels.PanelShot
import mv.obitech.crundi.ui.panels.PanelsScreen
import mv.obitech.crundi.ui.panels.PanelsState
import mv.obitech.crundi.ui.panels.WidgetAlert
import mv.obitech.crundi.ui.panels.WidgetGrantAlert
import mv.obitech.crundi.ui.panels.WidgetMoreMenuItems
import mv.obitech.crundi.ui.panels.WidgetMoreSheetRows
import mv.obitech.crundi.ui.panels.WidgetOps
import mv.obitech.crundi.ui.panels.WidgetTone
import mv.obitech.crundi.ui.panels.WidgetTopChip
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.ShellCallbacks
import mv.obitech.crundi.ui.shell.ShellScaffold
import mv.obitech.crundi.ui.shell.ShellSheet
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * Widgets (build spec 6, 7.2): the Widgets tab, a widget pane's picker, a chat's dock and its "…", the inline
 * card, the top bar's chips and the phone's More rows, the chip's popover, the alert lines and Delete. The
 * widget's own HTML is a WebView, which a screenshot cannot draw: PanelFrame shows a still stand-in where it goes
 * (inspection mode), so these images show everything native. A floating menu is a window of its own, which a
 * picture of the screen does not take: the tablet's menus are drawn as their panels, in place.
 */
class PanelsScreens : ScreenshotTest() {
    private val widgets: List<Widget> = FakeApi.model("widgets", "widgets")
    private val doc: WidgetDoc = FakeApi.model("widget-doc")
    private val versions: List<WidgetVersion> = FakeApi.model("widget-versions", "versions")
    private val chipValues = mapOf("test-count" to "412 passed", "usage-gauge" to "46%")
    private val docked get() = widgets.filter { it.slot == "dock" } + widgets.first().copy(id = "ci-status", title = "CI status", slot = "dock", collapsed = true, meta = null)

    private companion object { const val TABLET = "+w1000dp-h800dp" }

    // ─── The Widgets tab ───

    @Test fun tab() = shoot("panels-tab") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board")) }
    @Test @Config(qualifiers = TABLET) fun tabTablet() = shoot("panels-tab-tablet") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board")) }
    /** The phone's bar buttons in its "…" sheet. */
    @Test fun tabPhoneMore() = shoot("widgets-tab-phone") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board", moreOpen = true)) }
    @Test @Config(qualifiers = TABLET) fun tabGrantTablet() = shoot("panels-tab-approve-tablet") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "deploy-log")) }
    @Test fun history() = shoot("panels-history") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board", PanelPane.History, versions = Load.Ready(versions))) }
    @Test @Config(qualifiers = TABLET) fun historyTablet() = shoot("panels-history-tablet") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board", PanelPane.History, versions = Load.Ready(versions))) }
    @Test fun checks() = shoot("panels-checks") {
        PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board", PanelPane.Checks, shots = Load.Ready(listOf(PanelShot("cell", "live"), PanelShot("dock", "empty")))))
    }
    // The Checks pictures in a row that scrolls sideways (wf-shots, spec 7c 3.4), at 390 and 1280; a tap opens the media viewer (media-checks).
    @Test fun checksPhone() { onPhone(); shoot("media-checks-tab") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board", PanelPane.Checks, shots = Load.Ready(listOf(PanelShot("cell", "live"), PanelShot("dock", "empty"), PanelShot("pane", "live"))))) } }
    @Test fun checksWide() { onWide(); shoot("media-checks-tab-wide") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board", PanelPane.Checks, shots = Load.Ready(listOf(PanelShot("cell", "live"), PanelShot("dock", "empty"), PanelShot("pane", "live"))))) } }
    @Test fun closed() = shoot("panels-closed") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "old-chart")) }
    @Test fun empty() = shoot("panels-empty") { PanelsScreen(PanelsState("dhivo-socials", Load.Ready(emptyList()))) }
    @Test fun globalEmpty() = shoot("panels-global-empty") { PanelsScreen(PanelsState("", Load.Ready(emptyList()))) }
    @Test fun olderServer() = shoot("panels-older-server") { PanelsScreen(PanelsState("crundi", Load.Failed(mv.obitech.crundi.api.ErrorWords.NOT_SUPPORTED))) }
    @Test fun error() = shoot("panels-error") { PanelsScreen(PanelsState("crundi", Load.Failed("The server cannot be reached. Check the connection and try again."))) }
    /** Delete asks in the shared dialog (F1): a sheet on the phone, centred and 560 wide on a tablet; Cancel the default, Delete danger. */
    @Test fun delete() = shoot("widget-delete") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board", deleting = true)) }
    @Test @Config(qualifiers = TABLET) fun deleteTablet() = shoot("widget-delete-tablet") {
        // The dialog is a window of its own, which a screenshot leaves out: its panel is drawn centred over the scrim.
        Box(Modifier.fillMaxSize()) {
            PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board"))
            DsTheme {
                Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.Center) {
                    DsDialogPanel(deleteTitle(widgets.first()), {}, description = DELETE_WORDS, closeButton = false) { DeleteWidgetButtons({}, {}) }
                }
            }
        }
    }
    /** A narrow tablet bar: the buttons that do not fit go into "…" at its end, in the bar's order (decision b). */
    @Test @Config(qualifiers = "+w700dp-h800dp") fun tabBarFolds() = shoot("widgets-tab-bar-fold") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board")) }
    /** The phone's "…" sheet at Move to's step: the back row, then the places (F11). */
    @Test fun tabMoveSheet() = shoot("widgets-tab-move-sheet") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "build-board", moreOpen = true, moving = true)) }
    /** The phone's strip with a widget waiting: its dot and the "approve" badge, as its row (F9). */
    @Test fun tabStripApprove() = shoot("widgets-tab-strip-approve") { PanelsScreen(PanelsState("crundi", Load.Ready(widgets), "deploy-log")) }

    // ─── A widget's pane ───

    @Test fun picker() = shoot("panels-pane-picker") { PanelPicker(Load.Ready(widgets), "crundi") }
    @Test fun pickerEmpty() = shoot("panels-pane-picker-empty") { PanelPicker(Load.Ready(emptyList()), "crundi") }
    @Test fun pane() = shoot("panels-pane") { PanelFrame("crundi", "build-board", "cell", Modifier.fillMaxSize()) }

    // ─── The dock ───

    @Test fun dock() = shoot("panels-dock") {
        Column(Modifier.fillMaxSize()) {
            PanelDock("crundi", docked, 380.dp)
            Conversation()
        }
    }
    /** A tablet chat 900 or wider: the docked widget in the column beside the messages, a lone card filling it. */
    @Test @Config(qualifiers = TABLET) fun dockSideTablet() = shoot("panels-dock-side-tablet") {
        DsTheme {
            // The chat's widget list as the server sends it, so the dock has its widget (F218).
            val scope = androidx.compose.runtime.rememberCoroutineScope()
            val lists = androidx.compose.runtime.remember { WidgetListStore(null, scope).seed("crundi", docked.take(1).map { it.copy(chat = "a1b2c3d4e5f60718", state = "open") }) }
            androidx.compose.runtime.CompositionLocalProvider(LocalWidgetLists provides lists) {
                Box(Modifier.fillMaxSize().background(DsColors.Bg0)) { WithPanelDock("a1b2c3d4e5f60718") { Conversation() } }
            }
        }
    }
    /** Beside the messages with others: each card as tall as its content; the one waiting for approval first. */
    @Test @Config(qualifiers = TABLET) fun dockSideManyTablet() = shoot("panels-dock-side-many-tablet") {
        DsTheme {
            Row(Modifier.fillMaxSize().background(DsColors.Bg0)) {
                Box(Modifier.weight(1f)) { Conversation() }
                PanelDock("crundi", docked, 800.dp, Modifier.width(400.dp), side = true)
            }
        }
    }
    /** The dock's "…" on the phone: a sheet with Move to, Collapse, Open in the Widgets tab and Keep. */
    @Test fun dockMenu() = shoot("widget-dock-menu") {
        val w = docked.first()
        Box(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize()) {
                PanelDock("crundi", docked, 380.dp)
                Conversation()
            }
            PhoneSheet(w.title) { WidgetMoreSheetRows(w, DockMore, WidgetOps.None, false, {}, moving = false, onMove = {}, done = {}) }
        }
    }
    /**
     * The same on a tablet: the menu by the "…", and Move to's slots in a submenu beside its row, top to top (F11). Both
     * are drawn as panels: a real menu asks for frames while it is open, and Robolectric then waits a quarter of an hour.
     */
    @Test @Config(qualifiers = TABLET) fun dockMenuTablet() = shoot("widget-dock-menu-tablet") {
        val w = docked.first()
        Box(Modifier.fillMaxSize()) {
            Column(Modifier.fillMaxSize()) {
                PanelDock("crundi", docked, 380.dp)
                Conversation()
            }
            DsTheme {
                Row(Modifier.align(Alignment.TopEnd).padding(top = 44.dp, end = 16.dp), horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                    DsMenuPanel { WidgetMoreMenuItems(w, DockMore, WidgetOps.None, false, {}, moving = false, onMove = {}, done = {}) }
                    DsMenuPanel(title = "Move to") { WidgetMoveMenuItems(w, WidgetOps.None, done = {}) }
                }
            }
        }
    }
    /** Move to's slots as the phone's sheet's next step: the back row, then the places, the current one ticked. */
    @Test fun moveSheet() = shoot("widget-move-sheet") {
        DsTheme {
            Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
                DsSheetSurface(title = "Move to") { WidgetMoveSheetRows(docked.first(), WidgetOps.None, onBack = {}, done = {}) }
            }
        }
    }

    // ─── Inline in the transcript ───

    // The card of another project's chat (the fixture's build board is a pane of the shown project, "crundi"):
    // it draws the widget. In the shown project's chat it is the pane's placeholder (F24).
    @Test fun inline() = shoot("widget-inline") { Transcript { InlineWidgetCard("dhivo-socials", "build-board") } }
    @Test @Config(qualifiers = TABLET) fun inlineTablet() = shoot("widget-inline-tablet") { Transcript { InlineWidgetCard("dhivo-socials", "build-board") } }
    /** Opened as a pane: the card is its header only, "In a pane", and Go to pane in place of Open as a pane (F24). */
    @Test fun inlineInPane() = shoot("widget-inline-in-pane") { Transcript { InlineWidgetCard("crundi", "build-board") } }
    @Test @Config(qualifiers = TABLET) fun inlineInPaneTablet() = shoot("widget-inline-in-pane-tablet") { Transcript { InlineWidgetCard("crundi", "build-board") } }
    @Test fun inlineMenu() = shoot("widget-inline-menu") {
        val w = widgets.first { it.id == "build-board" }
        Box(Modifier.fillMaxSize()) {
            Transcript { InlineWidgetCard("dhivo-socials", "build-board") }
            PhoneSheet(w.title) { WidgetMoreSheetRows(w, InlineMore, WidgetOps.None, false, {}, moving = false, onMove = {}, done = {}) }
        }
    }

    /** A phone's sheet over the scrim, as it opens from a "…" (drawn in place: the sheet is a window of its own). */
    @Composable
    private fun PhoneSheet(title: String, rows: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
        DsTheme {
            Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
                DsSheetSurface(title = title, content = rows)
            }
        }
    }

    // ─── Chips ───

    /** The chip's forms (3.4): with a tone, plain, waiting for approval, a long value; then pressed. */
    @Test @Config(qualifiers = TABLET) fun chip() = shoot("widget-chip") {
        DsTheme {
            Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    WidgetTopChip("Tests", "tests", "412 passed", {}, tone = WidgetTone.Ok)
                    WidgetTopChip("CI", "ci", "failed", {}, tone = WidgetTone.Bad)
                    WidgetTopChip("Usage", "Usage", "46%", {})
                    WidgetTopChip("Deploy log", "Deploy", "", {}, approve = true)
                    WidgetTopChip("Release", "release", "1.31.0-dev.33 building for every platform", {})
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) { WidgetTopChip("Tests", "tests", "412 passed", {}, tone = WidgetTone.Ok, open = true) }
                // A widget with its own face (O7): the chip frame's still stand-in, as wide as the widget said.
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    WidgetFaceChip("crundi", "build-board", "Build board", "Build", "", {}, faceWidth = 120, onFaceWidth = {})
                    WidgetFaceChip("crundi", "usage-gauge", "Usage", "Usage", "46%", {}, faceWidth = 0, onFaceWidth = {})
                }
            }
        }
    }
    /** The top bar with its chips on a tablet. */
    @Test @Config(qualifiers = "+w1280dp-h800dp") fun chipsInTheBar() = shoot("widget-chips-bar-tablet", services = FakeServices.default(FakeServices.shellData)) {
        ShellScaffold(FakeServices.shellData, Area.Workbench, showChrome = true, callbacks = ShellCallbacks(onVoice = {})) { Conversation() }
    }
    /** O7: the phone's More sheet, the chips as rows of its Widgets group with their values on the right. */
    @Test @Config(qualifiers = "+w412dp-h1400dp") fun moreRows() = shoot("widget-more-rows", services = FakeServices.default(FakeServices.shellData)) {
        ShellScaffold(FakeServices.shellData, Area.Workbench, showChrome = true, callbacks = ShellCallbacks(onVoice = {}), startSheet = ShellSheet.More) { Conversation() }
    }
    @Test @Config(qualifiers = TABLET) fun chips() = shoot("panels-chips") {
        DsTheme { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopEnd) { ChipsPopoverCard(widgets.filter { it.isChip }, chipValues, null, "crundi", Modifier.padding(top = 52.dp, end = 12.dp), phone = false) } }
    }
    @Test @Config(qualifiers = TABLET) fun chipOpen() = shoot("panels-chip-open") {
        DsTheme { Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopEnd) { ChipsPopoverCard(widgets.filter { it.isChip }, chipValues, widgets.first { it.id == "test-count" }, "crundi", Modifier.padding(top = 52.dp, end = 12.dp), phone = false) } }
    }
    /** The phone: a chip opens its widget in a sheet (its head, then the widget). */
    @Test fun chipOpenPhone() = shoot("panels-chip-open-phone") {
        DsTheme {
            Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
                DsSheetSurface { ChipsPopoverCard(widgets.filter { it.isChip }, chipValues, widgets.first { it.id == "test-count" }, "crundi", phone = true) }
            }
        }
    }
    @Test fun chipsPhone() = shoot("panels-chips-phone") {
        DsTheme {
            Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
                DsSheetSurface { ChipsPopoverCard(widgets.filter { it.isChip }, chipValues, null, "crundi", phone = true) }
            }
        }
    }

    // ─── Alert lines ───

    /** Approval (--warn), could not be loaded and did not start (--bad), at the top of a card's body. */
    @Test fun alerts() = shoot("panels-grant") {
        DsTheme {
            Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                WidgetGrantAlert(doc.grant, {}, {})
                WidgetAlert("This widget could not be loaded: No such widget") { DsButton("Retry", {}, small = true, icon = "refresh") }
                WidgetAlert("This widget did not start") { DsButton("Retry", {}, small = true, icon = "refresh") }
            }
        }
    }

    @Composable
    private fun Conversation() {
        Box(Modifier.fillMaxWidth().padding(16.dp)) { Text("The chat's conversation goes on below the dock.", style = DsType.Desc) }
    }

    /** A sample transcript with the card where the widget_open call is. */
    @Composable
    private fun Transcript(card: @Composable () -> Unit) = DsTheme {
        // The lists as the app has them by then: build-board open as a cell in "crundi", the project shown (F74). Its
        // meta as it reads once its data is in (the template's data comes over the network, after the picture).
        val scope = androidx.compose.runtime.rememberCoroutineScope()
        val shown = widgets.map { if (it.id == "build-board") it.copy(meta = kotlinx.serialization.json.JsonPrimitive("7.5 min")) else it }
        val lists = androidx.compose.runtime.remember { WidgetListStore(null, scope).seed("crundi", shown).seed("dhivo-socials", shown) }
        androidx.compose.runtime.CompositionLocalProvider(LocalWidgetLists provides lists) { TranscriptBody(card) }
    }

    @Composable
    private fun TranscriptBody(card: @Composable () -> Unit) {
        Column(Modifier.fillMaxSize().background(DsColors.Bg0).padding(DsDimens.S3)) {
            Text("Here is the build board, live while the build runs.", style = DsType.Body)
            card()
            Text("It updates on its own; open it as a pane to keep it beside the chat.", style = DsType.Body, modifier = Modifier.padding(top = DsDimens.S3))
        }
    }
}
