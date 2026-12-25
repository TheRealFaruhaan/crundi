package mv.obitech.crundi.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import mv.obitech.crundi.api.model.LinkInfo
import mv.obitech.crundi.api.model.LinkedTask
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.model.MediaLink
import mv.obitech.crundi.api.model.MindNode
import mv.obitech.crundi.ui.ds.DsDialogPanel
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.planning.IdeaDetails
import mv.obitech.crundi.ui.planning.LinkPickerBody
import mv.obitech.crundi.ui.planning.Load
import mv.obitech.crundi.ui.planning.MIND_HELP
import mv.obitech.crundi.ui.planning.MindDetailsCtx
import mv.obitech.crundi.ui.planning.MindDraft
import mv.obitech.crundi.ui.planning.MindFilter
import mv.obitech.crundi.ui.planning.MindFoot
import mv.obitech.crundi.ui.planning.MindHelpAll
import mv.obitech.crundi.ui.planning.MindHelpBody
import mv.obitech.crundi.ui.planning.MindMapCallbacks
import mv.obitech.crundi.ui.planning.MindMapScreen
import mv.obitech.crundi.ui.planning.MindPopup
import mv.obitech.crundi.ui.planning.MovePickerBody
import mv.obitech.crundi.ui.planning.SendToChat
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import org.junit.Test

/**
 * The Mindmap tab on the design system (spec 7c, 3.2), at 390 and 1280: the map, a selection with the touch bar,
 * typing in place and several in a row, search, the filters' "N ideas hidden", the details (a sheet, a column), their
 * Edit, Delete's question, Link and Move with a search and a tree, help with Touch first.
 */
class MindMapScreens : ScreenshotTest() {
    private val projects = listOf(
        ProjectSummary("crundi", "Crundi", "/home/farhan/crundi"),
        ProjectSummary("dhivo-socials", "Dhivo socials", "/home/farhan/dhivo-socials"),
        ProjectSummary("ledger", "Ledger", "/home/farhan/ledger"),
    )
    // The fakes, one idea on a finished card (hidden while Show finished is off), one in another project.
    private val mm = PlanningFakes.mindmap.let { m ->
        m.copy(nodes = m.nodes + listOf(
            MindNode("mm11", "Old login screen", parentId = "mm6", effectiveProject = "crundi", linkedTask = LinkedTask("crundi", "t9"),
                linkedTaskInfo = LinkInfo(kind = "task", project = "crundi", taskId = "t9", title = "Old login screen", status = "done")),
            MindNode("mm12", "Spring campaign", project = "dhivo-socials", effectiveProject = "dhivo-socials"),
            MindNode("mm13", "Reels plan", parentId = "mm12", effectiveProject = "dhivo-socials"),
        ))
    }
    private val media = Load.Ready(listOf(
        MediaItem("md1", "login-sketch.png", "image/png", "png", 182_000, "image", "crundi", "Crundi", MediaLink("node", nodeId = "mm1"), "alive", "Login flow"),
        MediaItem("md2", "safari-cookies.pdf", "application/pdf", "pdf", 1_240_000, "pdf", "crundi", "Crundi", MediaLink("node", nodeId = "mm1"), "alive", "Login flow"),
        MediaItem("md3", "voice-idea.m4a", "audio/mp4", "m4a", 640_000, "audio", null, null, MediaLink("node", nodeId = "mm10"), "alive", "Voice notes in chats"),
    ))
    private val board = PlanningFakes.board
    private fun node(id: String) = mm.nodes.first { it.id == id }

    // ─── 390 ───
    @Test fun map() { onPhone(); shoot("mindmap-map") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media) } }
    @Test fun selected() { onPhone(); shoot("mindmap-selected") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialSelected = "mm6") } }
    @Test fun editing() { onPhone(); shoot("mindmap-editing") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialSelected = "mm2", initialEditing = "mm2") } }
    @Test fun draft() { onPhone(); shoot("mindmap-draft") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialSelected = "mm5", initialDraft = MindDraft("mm1", "mm5")) } }
    @Test fun search() { onPhone(); shoot("mindmap-search") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialFilter = "session") } }
    // Ctrl+Shift+Down while editing "Session refresh": saved, and the editing is on "Remember me".
    @Test fun walkEditing() { onPhone(); shoot("mindmap-walk-editing") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialSelected = "mm3", initialEditing = "mm3") } }
    @Test fun hidden() { onPhone(); shoot("mindmap-hidden") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialHidden = setOf("dhivo-socials"), initialShowFinished = false) } }
    @Test fun empty() { onPhone(); shoot("mindmap-empty") { MindMapScreen(Load.Ready(mm.copy(nodes = emptyList())), projects, "crundi") } }
    @Test fun failed() { onPhone(); shoot("mindmap-failed") { MindMapScreen(Load.Failed("Could not reach dev.faruhaan.com."), projects, "crundi") } }
    @Test fun details() { onPhone(1200); shoot("mindmap-details") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialSelected = "mm1", initialPopup = MindPopup.Details("mm1")) } }
    @Test fun detailsNoChat() { onPhone(1200); shoot("mindmap-details-no-chat") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, cb = MindMapCallbacks(sendWhy = { SendToChat.NONE }), initialSelected = "mm1", initialPopup = MindPopup.Details("mm1")) } }
    @Test fun detailsEdit() { onPhone(1000); shoot("mindmap-details-edit") { Sheet("Edit idea", foot = null) { Details("mm1", editing = true) } } }
    @Test fun delete() { onPhone(); shoot("mindmap-delete-ask") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialSelected = "mm1", initialPopup = MindPopup.Delete("mm1")) } }
    @Test fun link() { onPhone(1000); shoot("mindmap-link") { Sheet("Scope to a project \u2014 or link a task") { LinkPickerBody(mm, node("mm9"), projects, "crundi", mapOf("crundi" to Load.Ready(board)), MindMapCallbacks()) {} } } }
    @Test fun linkLocked() { onPhone(1000); shoot("mindmap-link-scoped") { Sheet("Scope to a project \u2014 or link a task") { LinkPickerBody(mm, node("mm2"), projects, "crundi", mapOf("crundi" to Load.Ready(board)), MindMapCallbacks()) {} } } }
    @Test fun move() { onPhone(1000); shoot("mindmap-move") { Sheet("Move \u201cLive graph\u201d") { MovePickerBody(mm, node("mm8"), MindMapCallbacks()) {} } } }
    @Test fun help() { onPhone(1800); shoot("mindmap-help") { Help(phone = true) } }

    // ─── 1280 ───
    @Test fun mapWide() { onWide(); shoot("mindmap-map-wide") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media) } }
    @Test fun selectedWide() { onWide(); shoot("mindmap-selected-wide") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialSelected = "mm6") } }
    @Test fun draftWide() { onWide(); shoot("mindmap-draft-wide") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialSelected = "mm5", initialDraft = MindDraft("mm1", "mm5")) } }
    @Test fun detailsWide() { onWide(); shoot("mindmap-details-wide") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialSelected = "mm1", initialPopup = MindPopup.Details("mm1")) } }
    @Test fun searchWide() { onWide(); shoot("mindmap-search-wide") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialFilter = "session") } }
    @Test fun hiddenWide() { onWide(); shoot("mindmap-hidden-wide") { MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialHidden = setOf("dhivo-socials", MindFilter.GENERAL), initialShowFinished = false) } }
    @Test fun emptyWide() { onWide(); shoot("mindmap-empty-wide") { MindMapScreen(Load.Ready(mm.copy(nodes = emptyList())), projects, "crundi") } }
    // A dialog's own window is not in a picture: its panel is drawn over the map, as it stands.
    @Test fun detailsEditWide() { onWide(); shoot("mindmap-details-edit-wide") { Over("Edit idea", foot = null) { Details("mm1", editing = true) } } }
    @Test fun linkWide() { onWide(); shoot("mindmap-link-wide") { Over("Scope to a project — or link a task") { LinkPickerBody(mm, node("mm9"), projects, "crundi", mapOf("crundi" to Load.Ready(board)), MindMapCallbacks()) {} } } }
    @Test fun moveWide() { onWide(); shoot("mindmap-move-wide") { Over("Move “Live graph”") { MovePickerBody(mm, node("mm8"), MindMapCallbacks()) {} } } }
    @Test fun helpWide() { onWide(1400); shoot("mindmap-help-wide") { Help(phone = false) } }

    @androidx.compose.runtime.Composable
    private fun Details(id: String, editing: Boolean) {
        val collapsed = remember { mutableStateListOf<String>() }
        IdeaDetails(MindDetailsCtx(mm, MindMapCallbacks(), media.value, projects, collapsed, {}, {}, {}), node(id), initialEditing = editing)
    }

    @androidx.compose.runtime.Composable
    private fun Help(phone: Boolean) {
        val all = MIND_HELP.flatMap { (g, rows) -> rows.filter { it.picture != null }.map { g + "/" + it.keys } }
        // Two pictures open, as after a tap on their rows.
        val open = remember { mutableStateListOf(all[0], all[3]) }
        // Show all pictures in the head, beside the title, as the dialog has it.
        val head = @androidx.compose.runtime.Composable { MindHelpAll(open, all) }
        if (phone) Sheet("Mindmap shortcuts", foot = "Close", head = head) { MindHelpBody(open, all, true) }
        else Over("Mindmap shortcuts", foot = "Close", head = head) { MindHelpBody(open, all, false) }
    }

    /** A sheet over the map, as the phone shows a dialog. */
    @androidx.compose.runtime.Composable
    private fun Sheet(title: String, foot: String? = "Cancel", head: (@androidx.compose.runtime.Composable () -> Unit)? = null, content: @androidx.compose.runtime.Composable () -> Unit) {
        MindMapScreen(Load.Ready(mm), projects, "crundi", media = media)
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.BottomCenter) {
            DsSheetSurface(Modifier.fillMaxWidth(), title = title, form = true, dialog = true, headAction = head) {
                androidx.compose.foundation.layout.Column(Modifier.padding(DsDimens.S2)) { content(); if (foot != null) MindFoot(foot) {} }
            }
        }
    }

    /** A dialog's panel over the map. */
    @androidx.compose.runtime.Composable
    private fun Over(title: String, foot: String? = "Cancel", head: (@androidx.compose.runtime.Composable () -> Unit)? = null, content: @androidx.compose.runtime.Composable () -> Unit) {
        MindMapScreen(Load.Ready(mm), projects, "crundi", media = media, initialSelected = "mm8")
        Box(Modifier.fillMaxSize().background(DsColors.Scrim), contentAlignment = Alignment.Center) {
            DsDialogPanel(title, {}, closeButton = false, headAction = head) {
                // As the app's dialogs: the body on the title's and the foot's edge (F56).
                androidx.compose.foundation.layout.Column(Modifier.padding(horizontal = DsDimens.S2)) { content(); if (foot != null) MindFoot(foot) {} }
            }
        }
    }
}
