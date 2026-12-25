package mv.obitech.crundi.ui.workbench

import mv.obitech.crundi.ui.chats.RenameDialog
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.operations.notLoaded
import mv.obitech.crundi.ui.theme.DsTheme
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import android.widget.Toast
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.pager.PagerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import mv.obitech.crundi.ui.chats.PcPullRoute
import mv.obitech.crundi.ui.chats.TitleBy
import mv.obitech.crundi.ui.chats.rememberPcPullOpen
import mv.obitech.crundi.api.liveErrorText
import mv.obitech.crundi.ui.shell.Area
import mv.obitech.crundi.ui.shell.LocalAppServices

/** The Workbench tab (Lead). [onAddProject]: the empty workbench's Add project. */
fun NavGraphBuilder.workbenchGraph(onAddProject: () -> Unit = {}) {
    composable(Area.Workbench.key) { WorkbenchRoute(onAddProject) }
}

/** The Workbench with live data: the current project's controller from [LocalWorkbench]. */
@Composable
fun WorkbenchRoute(onAddProject: () -> Unit = {}) {
    val wb = LocalWorkbench.current ?: return
    val api = LocalAppServices.current.api
    // Nothing from the server yet: say so (loading, or why it is not coming) instead of an empty launcher.
    if (!wb.loaded && wb.project != null) {
        val status by remember(api) { api.events.status }.collectAsState()
        val failure by remember(api) { api.events.failure }.collectAsState()
        val why = liveErrorText(status, failure)
        DsTheme {
            if (why != null) DsFailed(notLoaded("the workbench", why), onRetry = { api.events.reconnect() }, modifier = Modifier.fillMaxSize())
            else DsLoading(Modifier.semantics { contentDescription = "Opening the workbench" })
        }
        return
    }
    val ui = wb.ui()
    // Each project's workbench is its own, and opens on the panel shown last there (wb.focused), at once.
    key(wb) {
        val pager = remember { PagerState(wb.focused?.let { wb.tree.stripColumn(it) }?.coerceAtLeast(0) ?: 0) { wb.tree.columns().size } }
        // A pane just added or asked for comes into view (its column, its place in the stack, its chip).
        WorkbenchScreen(ui, wb, pager = pager, onAddProject = onAddProject, reveal = wb.reveal, onRevealed = { wb.reveal = null }) { v -> PaneBody(v, wb) }
    }

    wb.renaming?.let { v ->
        var name by remember(v.key) { mutableStateOf(v.title) }
        RenameDialog(
            if (v.kind == PaneKind.Chat) "Rename chat" else "Rename terminal", name, { name = it },
            onSave = { wb.renaming = null; wb.applyRename(v, name) }, onDismiss = { wb.renaming = null },
            // A title that is held (typed by the person, or of unknown hand): it can be given back.
            onLetClaude = if (TitleBy.offered(v.pane)) ({ wb.renaming = null; wb.letClaudeName(v) }) else null,
        )
    }
    // "Bring changes back" from a pane's "…": the look first, progress and the result (ui.chats.PcPull), as a terminal's own.
    wb.pulling?.let { v ->
        val id = v.paneId
        val pullOpen = rememberPcPullOpen()
        if (id != null) PcPullRoute(api, id, v.pane?.runsOn?.name.orEmpty(), onOpen = pullOpen) { wb.pulling = null }
    }
    wb.chooser?.let { c ->
        SessionChooserDialog(c, onNew = wb::chooseNew, onPick = wb::choosePick, onResume = wb::chooseResume, onBack = wb::chooserBack, onCancel = wb::cancelChooser)
    }
    val ctx = LocalContext.current
    LaunchedEffect(wb.notice) {
        wb.notice?.let { Toast.makeText(ctx.applicationContext, it, Toast.LENGTH_LONG).show(); wb.notice = null }
    }
}
