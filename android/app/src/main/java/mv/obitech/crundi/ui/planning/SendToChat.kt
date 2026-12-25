package mv.obitech.crundi.ui.planning

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.api.model.ServerState
import mv.obitech.crundi.ui.chats.ChatDrafts
import mv.obitech.crundi.ui.ds.DsActItem
import mv.obitech.crundi.ui.ds.DsActionRows
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices

/** Send to a chat, for a note's blocks and an idea: which chats there are, and why one, or none, can take words now. */
object SendToChat {
    const val NONE = "This project has no chat open"
    /** The same for an idea of no project, which may go to any project's chat. */
    const val NONE_AT_ALL = "No chat is open"
    const val PARKED = "Resume this pane first"

    /** The project's chats in their order (every project's when null), the parked ones too; null before the server's state is known. */
    fun chats(state: ServerState?, project: String?): List<Pane>? = state?.terminals
        ?.filter { (it.isChat || (it.isParked && it.paneKind == "ui")) && (project == null || it.project.equals(project, true)) }?.sortedBy { it.order }

    /** Why "Send to a chat" cannot be used: the project has none; null when it can, or when that is not known yet. */
    fun why(state: ServerState?, project: String): String? = whyAmong(homes(state), project)

    /** The projects with a chat, in lower case; null before the server's state is known. */
    fun homes(state: ServerState?): Set<String>? = chats(state, null)?.map { it.project.lowercase() }?.toSet()

    /** [why] among the [homes]: an idea of no [project] needs a chat of any. */
    fun whyAmong(homes: Set<String>?, project: String?): String? = when {
        homes == null -> null
        project == null -> if (homes.isEmpty()) NONE_AT_ALL else null
        project.lowercase() in homes -> null
        else -> NONE
    }

    /** The chats to choose from: a parked one takes no words until it is resumed, as with a drop. */
    fun items(chats: List<Pane>, onPick: (Pane) -> Unit): List<DsActItem> =
        chats.map { p -> DsActItem(p.title.ifBlank { "Chat" }, icon = "message-square", why = if (p.isParked) PARKED else null) { onPick(p) } }
}

/**
 * Send to a chat: the chats of [project] (null: every one); [text] goes into the chosen one's message box, after what
 * is there ([join] between them), and it opens.
 */
@Composable
internal fun SendToChatSheet(project: String?, text: String, join: String, onDone: () -> Unit) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val ctx = LocalContext.current
    val state by remember(api) { api.events.state }.collectAsStateWithLifecycle(api.events.lastState)
    // Before the live state has come: the open chats, or why they could not be read.
    var read by remember { mutableStateOf<Load<List<Pane>>>(Load.Loading) }
    val known = state != null
    LaunchedEffect(project, known) {
        if (!known) read = try { Load.Ready(api.chats.list().filter { project == null || it.project.equals(project, true) }) } catch (e: ApiException) { Load.Failed(errorText(e)) }
    }
    DsBottomSheet(onDone, title = "Send to a chat", description = "It goes into the chat's message box, to send from there.") {
        when (val c = SendToChat.chats(state, project)?.let { Load.Ready(it) } ?: read) {
            is Load.Loading -> DsLoading(fill = false)
            is Load.Failed -> DsFailed(c.message, null)
            is Load.Ready -> if (c.value.isEmpty()) DsEmpty(if (project == null) SendToChat.NONE_AT_ALL else SendToChat.NONE, icon = "message-square", fill = false)
            else DsActionRows(SendToChat.items(c.value) { p ->
                val host = runCatching { java.net.URI(api.transport.baseUrl).host }.getOrNull().orEmpty()
                val box = ChatDrafts.of(ctx, host).Composer(p.id)
                val had = box.load()
                box.save(if (had.isBlank()) text else had.trimEnd() + join + text)
                nav.chat(p.id)
            }, onDone)
        }
    }
}
