package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.KanbanRun
import mv.obitech.crundi.api.model.KanbanTask
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.model.MediaLink
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.ds.DsPopoverPanel
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.planning.KanbanCallbacks
import mv.obitech.crundi.ui.planning.KanbanCardMenuItems
import mv.obitech.crundi.ui.planning.KanbanCardSheetRows
import mv.obitech.crundi.ui.planning.KanbanCtx
import mv.obitech.crundi.ui.planning.KanbanLayout
import mv.obitech.crundi.ui.planning.KanbanMedia
import mv.obitech.crundi.ui.planning.KanbanMediaBody
import mv.obitech.crundi.ui.planning.KanbanMoveItems
import mv.obitech.crundi.ui.planning.KanbanMoveSheetRows
import mv.obitech.crundi.ui.planning.KanbanRoute
import mv.obitech.crundi.ui.planning.KanbanScreen
import mv.obitech.crundi.ui.planning.KanbanTaskForm
import mv.obitech.crundi.ui.planning.KanbanTodoMenuItems
import mv.obitech.crundi.ui.planning.KanbanUi
import mv.obitech.crundi.ui.planning.KanbanView
import mv.obitech.crundi.ui.planning.Load
import mv.obitech.crundi.ui.planning.MediaThumbs
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Test
import org.robolectric.annotation.Config

/**
 * The Kanban of 7a 3.1 at the phone's 390 and the desktop's 1280: the board, the list (O2), the card's run line
 * (O3), its menu with Move to, Edit, Trash, History, attachments, the empty board and the states. Menus, popovers
 * and dialogs open in windows a picture does not take, so their panels are drawn over the screen here.
 */
class KanbanScreens : ScreenshotTest() {
    private val base = PlanningFakes.board
    private val board = base.copy(
        tasks = base.tasks.map {
            when (it.id) {
                "t2" -> it.copy(run = KanbanRun("run_mxwk", "r7", "running", "Web shell finished, Web tester working", ""))
                "t4" -> it.copy(run = KanbanRun("run_u2", "r12", "waiting", "Waiting on you: approve the plan for the next round", "warn"))
                "t6" -> it.copy(run = KanbanRun("run_r1", "r5", "finished", "Finished · merged", "over"))
                else -> it
            }
        } + KanbanTask("t9", "Import the old roadmap", "Cards from the 2025 board, status kept.", "parked"),
    )
    private val media = KanbanMedia(
        listOf(
            MediaItem("m1", "login-loop.png", kind = "image", link = MediaLink("task", taskId = "t1")),
            MediaItem("m2", "safari-har.pdf", kind = "pdf", link = MediaLink("task", taskId = "t1")),
            MediaItem("m3", "screen-recording.mp4", kind = "video", link = MediaLink("task", taskId = "t1")),
            MediaItem("m4", "cookie.txt", kind = "other", link = MediaLink("todo", taskId = "t1", todoId = "d3")),
            MediaItem("m5", "usage-sketch.png", kind = "image", link = MediaLink("task", taskId = "t4")),
        ),
    )
    private val t1 = board.tasks.first { it.id == "t1" }

    @Composable
    private fun screen(view: KanbanView = KanbanView.Board, layout: KanbanLayout = KanbanLayout.Board, ui: KanbanUi = KanbanUi(), b: Load<mv.obitech.crundi.api.model.KanbanBoard> = Load.Ready(board)) =
        KanbanScreen(b, view, {}, layout = layout, media = media, ui = ui)

    @Composable
    private fun ctx(ui: KanbanUi = KanbanUi()) = KanbanCtx(board, media, ui, KanbanCallbacks(), null, {}, dsPhone(), true) {}

    /** A panel over the screen: a sheet from the bottom on the phone, centred at 1280. */
    private fun over(name: String, under: @Composable () -> Unit = { screen() }, panel: @Composable () -> Unit) = shoot(name) {
        under()
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = if (dsPhone()) Alignment.BottomCenter else Alignment.Center) { panel() }
    }

    // ─── Phone, 390 ───
    @Test @Config(qualifiers = "w390dp-h844dp") fun board390() = shoot("kanban7a-board-390") { screen() }
    @Test @Config(qualifiers = "w390dp-h844dp") fun list390() = shoot("kanban7a-list-390") { screen(layout = KanbanLayout.List) }
    @Test @Config(qualifiers = "w390dp-h844dp") fun adding390() = shoot("kanban7a-adding-390") {
        screen(ui = KanbanUi().apply { addingIn = "in_progress"; taskDraft = "Ship the List view"; addingSub = "t1" })
    }
    @Test @Config(qualifiers = "w390dp-h844dp") fun cardMenu390() = over("kanban7a-cardmenu-390") {
        DsSheetSurface(Modifier.fillMaxWidth(), title = t1.title) { KanbanCardSheetRows(ctx(), t1) }
    }
    @Test @Config(qualifiers = "w390dp-h844dp") fun moveTo390() = over("kanban7a-moveto-390") {
        DsSheetSurface(Modifier.fillMaxWidth(), title = "Move to") { KanbanMoveSheetRows(ctx(), t1) }
    }
    @Test @Config(qualifiers = "w390dp-h844dp") fun edit390() = over("kanban7a-edit-390") {
        DsSheetSurface(Modifier.fillMaxWidth(), title = "Edit task", form = true, dialog = true) { KanbanTaskForm(board.statuses, t1.status, t1.title, t1.description, confirm = "Save", onCancel = {}) { _, _, _ -> } }
    }
    @Test @Config(qualifiers = "w390dp-h844dp") fun attachments390() = over("kanban7a-attachments-390") {
        DsSheetSurface(Modifier.fillMaxWidth(), title = "Attachments", form = true) { MediaThumbs(media.byTask["t1"].orEmpty(), {}) {} }
    }
    @Test @Config(qualifiers = "w390dp-h844dp") fun trash390() = shoot("kanban7a-trash-390") { screen(KanbanView.Trash) }
    @Test @Config(qualifiers = "w390dp-h844dp") fun history390() = shoot("kanban7a-history-390") { screen(KanbanView.History) }
    @Test @Config(qualifiers = "w390dp-h844dp") fun empty390() = shoot("kanban7a-empty-390") {
        screen(b = Load.Ready(board.copy(tasks = emptyList(), deletedTasks = emptyList(), history = emptyList())))
    }
    @Test @Config(qualifiers = "w390dp-h844dp") fun loading390() = shoot("kanban7a-loading-390") { screen(b = Load.Loading) }
    @Test @Config(qualifiers = "w390dp-h844dp") fun failed390() = shoot("kanban7a-failed-390") { screen(b = Load.Failed("Could not reach dev.faruhaan.com.")) }
    @Test @Config(qualifiers = "w390dp-h844dp") fun noProject390() = shoot("kanban7a-noproject-390", services = FakeServices.default(FakeServices.shellData.copy(currentProject = null))) { KanbanRoute() }
    @Test @Config(qualifiers = "w390dp-h844dp") fun media390() = over("kanban7a-media-390") {
        DsSheetSurface(Modifier.fillMaxWidth(), title = "Kanban media", form = true, dialog = true) { KanbanMediaBody(media.items, KanbanCallbacks()) {} }
    }
    /** A folded column (kept on this device, as the web's): its head alone, the rest 8 under their hairline. */
    @Test @Config(qualifiers = "w390dp-h844dp") fun folded390() = shoot("kanban7a-board-folded-390") { screen(ui = KanbanUi(setOf("col:backlog", "col:todo"))) }
    @Test @Config(qualifiers = "w300dp-h700dp") fun narrow300() = shoot("kanban7a-list-300") { screen(layout = KanbanLayout.List) }

    // ─── Desktop, 1280 ───
    @Test @Config(qualifiers = "w1280dp-h800dp") fun board1280() = shoot("kanban7a-board-1280") { screen() }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun list1280() = shoot("kanban7a-list-1280") { screen(layout = KanbanLayout.List) }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun adding1280() = shoot("kanban7a-adding-1280") {
        screen(ui = KanbanUi().apply { addingIn = "todo"; addingSub = "t1"; subDraft = "Try a second browser" })
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun cardMenu1280() = over("kanban7a-cardmenu-1280") {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            DsMenuPanel(Modifier.width(260.dp), title = t1.title) { KanbanCardMenuItems(ctx(), t1) }
            DsMenuPanel(Modifier.width(200.dp), title = "Move to") { KanbanMoveItems(ctx(), t1) }
        }
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun todoMenu1280() = over("kanban7a-todomenu-1280") {
        DsMenuPanel(Modifier.width(240.dp), title = t1.todos[2].text) { KanbanTodoMenuItems(ctx(), t1, t1.todos[2]) }
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun edit1280() = over("kanban7a-edit-1280") {
        DsDialogPanel("Edit task", {}, Modifier.width(560.dp)) { KanbanTaskForm(board.statuses, t1.status, t1.title, t1.description, confirm = "Save", onCancel = {}) { _, _, _ -> } }
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun editOther1280() = over("kanban7a-edit-other-1280") {
        val t = board.tasks.last()
        DsDialogPanel("Edit task", {}, Modifier.width(560.dp)) { KanbanTaskForm(board.statuses, t.status, t.title, t.description, confirm = "Save", onCancel = {}) { _, _, _ -> } }
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun attachments1280() = over("kanban7a-attachments-1280") {
        DsPopoverPanel("Attachments", Modifier.width(280.dp)) { MediaThumbs(media.byTask["t1"].orEmpty(), {}) {} }
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun media1280() = over("kanban7a-media-1280") {
        DsPopoverPanel("Kanban media", Modifier.width(320.dp).padding(0.dp)) { KanbanMediaBody(media.items, KanbanCallbacks()) {} }
    }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun trash1280() = shoot("kanban7a-trash-1280") { screen(KanbanView.Trash) }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun history1280() = shoot("kanban7a-history-1280") { screen(KanbanView.History) }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun empty1280() = shoot("kanban7a-empty-1280") {
        screen(b = Load.Ready(board.copy(tasks = emptyList(), deletedTasks = emptyList(), history = emptyList())))
    }
}
