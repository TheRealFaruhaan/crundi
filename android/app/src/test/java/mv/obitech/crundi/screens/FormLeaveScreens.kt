package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.ds.DsAskBody
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsLeaveAsk
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.planning.KanbanRoute
import mv.obitech.crundi.ui.planning.KanbanTaskForm
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Test
import org.robolectric.annotation.Config

/** Ruling 34: the question a form asks before it closes with its words changed, over Kanban's Edit task (phone and wide). */
class FormLeaveScreens : ScreenshotTest() {
    @Composable
    private fun Asked() {
        val phone = dsPhone()
        KanbanRoute()
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = if (phone) Alignment.BottomCenter else Alignment.Center) {
            val form: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit = {
                KanbanTaskForm(listOf("todo", "in_progress", "done"), "in_progress", "Ship the list view", "Rows, then the board.", confirm = "Save", onCancel = {}) { _, _, _ -> }
            }
            if (phone) DsSheetSurface(Modifier.fillMaxWidth(), title = "Edit task", form = true, dialog = true) { form(this) }
            else DsDialogPanel("Edit task", {}, Modifier.width(560.dp)) { form(this) }
        }
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = if (phone) Alignment.BottomCenter else Alignment.Center) {
            if (phone) DsSheetSurface(Modifier.fillMaxWidth(), title = DsLeaveAsk.title, form = true, dialog = true) { DsAskBody(DsLeaveAsk, {}, {}) }
            else DsDialogPanel(DsLeaveAsk.title, {}, closeButton = false) { DsAskBody(DsLeaveAsk, {}, {}) }
        }
    }

    @Test @Config(qualifiers = "w390dp-h844dp") fun asked390() = shoot("form-leave-ask-390") { Asked() }
    @Test @Config(qualifiers = "w1280dp-h800dp") fun asked1280() = shoot("form-leave-ask-1280") { Asked() }
}
