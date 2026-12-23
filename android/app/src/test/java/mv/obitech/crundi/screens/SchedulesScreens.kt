package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import mv.obitech.crundi.api.model.Schedules
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionRows
import mv.obitech.crundi.ui.ds.DsAskBody
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsLeaveAsk
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.dsActs
import mv.obitech.crundi.ui.planning.Load
import mv.obitech.crundi.ui.planning.SAVED_ADDRESS_BELOW
import mv.obitech.crundi.ui.planning.ScheduleEditScreen
import mv.obitech.crundi.ui.planning.ScheduleForm
import mv.obitech.crundi.ui.planning.SchedulesScreen
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.theme.DsColors
import org.junit.Test
import org.robolectric.annotation.Config

/** The Schedule tab on the design system (spec 7c, 3.5): the list, the editor page in each of its states, the menu and the questions. */
class SchedulesScreens : ScreenshotTest() {
    private val sched = PlanningFakes.schedules
    private val projects = listOf(
        ProjectSummary("crundi", "Crundi", "/home/farhan/crundi"),
        ProjectSummary("dhivo-socials", "Dhivo socials", "/home/farhan/dhivo-socials"),
        ProjectSummary("ledger", "Ledger", "/home/farhan/ledger"),
    )
    private val mine = sched.copy(schedules = sched.schedules.filter { it.project == "crundi" })
    private val host = "dev.faruhaan.com"

    @Composable
    private fun edit(f: ScheduleForm, notice: String? = null, refusal: String? = null, hooks: Boolean = true, busy: String? = null) =
        ScheduleEditScreen(Load.Ready(f), projects, sched.services, PlanningFakes.board, notice, refusal, busy, hooks = hooks, serverHost = host)

    // ─── The list ───
    @Test fun list() = shoot("schedules-list") { SchedulesScreen(Load.Ready(sched), "crundi", false, {}, projects = projects, serverHost = host) }
    @Test fun listProject() = shoot("schedules-list-project") { SchedulesScreen(Load.Ready(mine), "crundi", true, {}, projects = projects, serverHost = host) }
    @Test fun listWebhook() = shoot("schedules-list-webhook") { SchedulesScreen(Load.Ready(sched.copy(schedules = listOf(PlanningFakes.hookKey, PlanningFakes.hookSigned))), "crundi", true, {}, projects = projects) }
    @Test fun empty() = shoot("schedules-empty") { SchedulesScreen(Load.Ready(Schedules()), "crundi", true, {}, projects = projects) }
    @Test fun emptyAll() = shoot("schedules-empty-all") { SchedulesScreen(Load.Ready(Schedules()), null, true, {}, projects = projects) }
    @Test fun failed() = shoot("schedules-failed") { SchedulesScreen(Load.Failed("Could not reach dev.faruhaan.com."), "crundi", true, {}, projects = projects) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun listWide() = shoot("schedules-list-wide") { SchedulesScreen(Load.Ready(sched), "crundi", false, {}, projects = projects, serverHost = host) }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun emptyWide() = shoot("schedules-empty-wide") { SchedulesScreen(Load.Ready(Schedules()), "crundi", true, {}, projects = projects) }

    // The row's "…" on the phone (a sheet), and the question before Delete.
    @Test fun rowMenu() = shoot("schedules-row-menu") {
        SchedulesScreen(Load.Ready(mine), "crundi", true, {}, projects = projects)
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
            DsSheetSurface(Modifier.fillMaxWidth(), title = PlanningFakes.hookKey.name) {
                DsActionRows(dsActs(listOf(DsActItem("Edit", "pencil") {}, DsActItem("Copy the address", "copy") {}), listOf(DsActItem("Delete", "trash", danger = true) {})), {})
            }
        }
    }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun deleteAsk() = shoot("schedules-delete-ask-wide") {
        SchedulesScreen(Load.Ready(sched), "crundi", false, {}, projects = projects)
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.Center) {
            DsDialogPanel("Delete “Morning review”?", {}, closeButton = false) {
                DsAskBody(DsAskSpec("Delete “Morning review”?", body = "It stops running, and its settings go. This cannot be undone.", confirm = "Delete", danger = true), {}, {}, icon = "trash")
            }
        }
    }

    // ─── The editor, a page ───
    @Test @Config(qualifiers = "+w412dp-h2000dp") fun editChat() = shoot("schedules-edit-chat") { edit(ScheduleForm(sched.schedules[0])) }
    @Test @Config(qualifiers = "+w412dp-h1600dp") fun editCommand() = shoot("schedules-edit-command") { edit(ScheduleForm(sched.schedules[1])) }
    @Test @Config(qualifiers = "+w412dp-h1600dp") fun editServiceOnce() = shoot("schedules-edit-service") { edit(ScheduleForm(sched.schedules[2])) }
    @Test @Config(qualifiers = "+w412dp-h2200dp") fun editAgent() = shoot("schedules-edit-agent") { edit(ScheduleForm(sched.schedules[3])) }
    // What is wrong goes under its field: no days picked, no name, no command.
    @Test fun editNoDays() = shoot("schedules-edit-no-days") {
        edit(ScheduleForm(sched.schedules[1]).apply { days.clear(); name = ""; command = ""; check() })
    }
    // The server refused: over the foot.
    @Test fun editRefused() = shoot("schedules-edit-refused") { edit(ScheduleForm(sched.schedules[1]), refusal = "The server cannot reach the project folder.") }
    // Saving, and starting its conversation.
    @Test fun editSaving() = shoot("schedules-edit-saving") { edit(ScheduleForm(sched.schedules[1]), busy = "Saving…") }
    // "When called" (server 1.21.1): a key in the address, then a signed one; a new one before its first save.
    @Test @Config(qualifiers = "+w412dp-h2200dp") fun webhookKey() = shoot("schedules-webhook-key") { edit(ScheduleForm(PlanningFakes.hookKey)) }
    @Test @Config(qualifiers = "+w412dp-h2000dp") fun webhookSigned() = shoot("schedules-webhook-signed") { edit(ScheduleForm(PlanningFakes.hookSigned)) }
    @Test @Config(qualifiers = "+w412dp-h2000dp") fun webhookNew() = shoot("schedules-webhook-new") {
        edit(ScheduleForm(ScheduleForm.blank("crundi")).apply { name = "Grafana alerts"; pickWhen("webhook") })
    }
    // Saved the first time: it stays open with its address.
    @Test @Config(qualifiers = "+w412dp-h2200dp") fun webhookSaved() = shoot("schedules-webhook-saved") { edit(ScheduleForm(PlanningFakes.hookKey), notice = SAVED_ADDRESS_BELOW) }
    // Leaving with changes asks the one shared question (DsLeaveAsk, F51), in the frame DsAsk gives it: a form sheet
    // on the phone, the dialog panel wide.
    @Test fun leaveAsk() = shoot("schedules-leave-ask") {
        edit(ScheduleForm(sched.schedules[1]))
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
            DsSheetSurface(Modifier.fillMaxWidth(), title = DsLeaveAsk.title, form = true, dialog = true) {
                DsAskBody(DsLeaveAsk, {}, {}, phone = true)
            }
        }
    }
    @Test @Config(qualifiers = "+w1280dp-h900dp") fun leaveAskWide() = shoot("schedules-leave-ask-wide") {
        edit(ScheduleForm(sched.schedules[1]))
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.Center) {
            DsDialogPanel(DsLeaveAsk.title, {}, closeButton = false) { DsAskBody(DsLeaveAsk, {}, {}, phone = false) }
        }
    }
    // A card's status as a condition, with a card picked.
    @Test @Config(qualifiers = "+w1280dp-h1800dp") fun conditionsWide() = shoot("schedules-edit-agent-wide") { edit(ScheduleForm(sched.schedules[3])) }
    // An older server: no When called.
    @Test fun editOld() = shoot("schedules-edit-old-server") { edit(ScheduleForm(sched.schedules[1]), hooks = false) }
    @Test @Config(qualifiers = "+w412dp-h1800dp") fun new() = shoot("schedules-new") { edit(ScheduleForm(ScheduleForm.blank("crundi"))) }
    // "Start a new one": it says the new conversation starts on save; one with none yet says it starts on the first save.
    @Test @Config(qualifiers = "+w412dp-h2200dp") fun freshChat() = shoot("schedules-edit-fresh-chat") { edit(ScheduleForm(PlanningFakes.hookKey).apply { freshChat = true }) }
    @Test @Config(qualifiers = "+w412dp-h2200dp") fun firstChat() = shoot("schedules-edit-first-chat") { edit(ScheduleForm(PlanningFakes.hookKey.copy(id = "", action = PlanningFakes.hookKey.action.copy(sessionId = ""))).apply { pickWhen("recurring") }) }
    @Test @Config(qualifiers = "+w1280dp-h1800dp") fun editWide() = shoot("schedules-edit-wide") { edit(ScheduleForm(sched.schedules[0])) }
    @Test @Config(qualifiers = "+w1280dp-h1900dp") fun webhookWide() = shoot("schedules-webhook-wide") { edit(ScheduleForm(PlanningFakes.hookSigned)) }
    @Test fun editLoading() = shoot("schedules-edit-failed") { ScheduleEditScreen(Load.Failed("This schedule is gone. It may have been deleted elsewhere."), projects, emptyList(), null, onRetry = {}) }
}
