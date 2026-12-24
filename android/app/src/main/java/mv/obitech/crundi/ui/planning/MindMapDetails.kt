package mv.obitech.crundi.ui.planning

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.layout.layout
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.api.model.KanbanBoard
import mv.obitech.crundi.api.model.MediaItem
import mv.obitech.crundi.api.model.LinkInfo
import mv.obitech.crundi.api.model.MindMap
import mv.obitech.crundi.api.model.MindNode
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.chats.ChatDrafts
import mv.obitech.crundi.ui.ds.DsFormLeave
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.DsFoot
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsFieldError
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsKeycap
import mv.obitech.crundi.ui.ds.DsListRow
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsNote
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsSearchField
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsTag
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.DsTreeItem
import mv.obitech.crundi.ui.ds.DsTreeRow
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.ProjectSummary
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.workbench.PaneDrop
import mv.obitech.crundi.ui.workspace.media.MediaStrip

/*
 * An idea's details (3.2), as the web's: its text, its link (or the project it is scoped to) with Open, its notes, how
 * many ideas are under it and when it was edited, its media strip with Attach, then Edit, Add child, Link / scope (or
 * Unlink), Move, Fold, Send to a chat and Delete. Edit turns the details into the idea's text and notes with Save.
 * Wide in a 320 column at the map's right, under 600 in a sheet. Link and Move are dialogs with a search and a tree
 * (a sheet on the phone); "Send to a chat" the project's chats; help "Mindmap shortcuts", touch first.
 */

/** The details' and the help's own sizes. */
object MmDetailDimens {
    val Gap = DsDimens.S3
    val NoteDot = 6.dp
    /** The idea's text: 14 at 1.5. */
    val Text = 14.sp
    val TextLine = 21.sp
    /** The help: the keys' column wide, the pictures under the words. */
    val HelpKeysW = 200.dp
    val HelpMoreIcon = 14.dp
    /** The link line's icon (mm-link__ic). */
    val LinkIcon = 14.dp
    /** A help picture's boxes: columns 92 apart, rows 30, each 74 by 20, 6 round the edge. */
    val DiaCol = 92f
    val DiaRow = 30f
    val DiaBoxW = 74f
    val DiaBoxH = 20f
    val DiaPad = 6f
    val DiaRound = 6f
    val DiaText = 9.5.sp
    val DiaLine = 1.5f
    val DiaDash = 3f
    val DiaEdge = 1f
    val DiaHeldOn = 4f
    val DiaHeldOff = 3f
}

/** What the details need beyond the idea: the map's files, its projects, and the ways out. */
class MindDetailsCtx(
    val m: MindMap,
    val cb: MindMapCallbacks,
    val media: List<MediaItem>,
    val projects: List<ProjectSummary>,
    val collapsed: MutableList<String>,
    val go: (MindPopup?) -> Unit,
    /** The shared viewer, on a picture of the strip. */
    val view: (Pair<List<MediaItem>, Int>) -> Unit,
    val onAddUnder: (String) -> Unit,
) {
    fun projectName(p: String) = projects.firstOrNull { it.alias.equals(p, true) }?.name?.ifEmpty { null } ?: p
}

/** The line under the text: the link, or the project the idea is scoped to; its icon and tone. Null: neither. */
internal data class MindLinkLine(val text: String, val icon: String, val tone: androidx.compose.ui.graphics.Color, val open: Boolean)

/** A link in words, also of a card or subtask in the trash (the web's linkWords). */
internal fun mindLinkWords(li: LinkInfo, name: (String) -> String): String =
    if (li.kind == "todo") "Subtask ${if (li.done) "done" else "open"}: ${li.text} · in ${li.taskTitle}" + if (li.deleted) ", deleted" else ""
    else "Kanban: ${li.project.ifEmpty { null }?.let(name).orEmpty()} · ${li.title} [${kanbanTitle(li.status)}${if (li.deleted) ", deleted" else ""}]"

internal fun mindLinkLine(n: MindNode, name: (String) -> String): MindLinkLine? {
    val li = n.linkedTaskInfo
    return when {
        n.linkedTask != null && (li == null || li.missing) -> MindLinkLine("Linked item no longer exists", "unlink", DsColors.Bad, false)
        li != null -> MindLinkLine(mindLinkWords(li, name), if (li.deleted) "unlink" else "link", if (li.deleted) DsColors.Bad else DsColors.Ok, !li.deleted)
        n.project != null -> MindLinkLine("Scoped to project “${name(n.project)}” (no task linked)", "folder", DsColors.T2, false)
        n.effectiveProject != null -> MindLinkLine("In project “${name(n.effectiveProject)}” (from the idea above)", "indent", DsColors.T2, false)
        else -> null
    }
}

/** The body of an idea's details, for the column or the sheet. */
@Composable
internal fun IdeaDetails(ctx: MindDetailsCtx, n: MindNode, phone: Boolean = dsPhone(), initialEditing: Boolean = false) {
    var editing by remember(n.id) { mutableStateOf(initialEditing) }
    if (editing) { IdeaEditor(ctx, n) { editing = false }; return }
    val m = ctx.m
    val cb = ctx.cb
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(MmDetailDimens.Gap)) {
        Text(n.text, style = DsType.Body.copy(fontSize = MmDetailDimens.Text, lineHeight = MmDetailDimens.TextLine, color = DsColors.T1))
        mindLinkLine(n, ctx::projectName)?.let { l ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsIcon(l.icon, size = MmDetailDimens.LinkIcon, tint = if (l.tone == DsColors.T2) DsColors.T3 else l.tone)
                Text(l.text, style = DsType.Desc.copy(color = if (l.tone == DsColors.Bad) DsColors.Bad else DsColors.T2), modifier = Modifier.weight(1f), maxLines = 3, overflow = TextOverflow.Ellipsis)
                if (l.open) DsButton("Open", {
                    val t = n.linkedTask
                    cb.onOpenCard(t?.project ?: n.linkedTaskInfo?.project.orEmpty(), t?.taskId.orEmpty())
                }, small = true, variant = DsButtonVariant.Ghost, icon = "external-link")
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            DsFieldLabel("Notes")
            if (n.notes.isEmpty()) Text("No notes yet", style = DsType.Desc.copy(color = DsColors.T3))
            for (note in n.notes) Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Box(Modifier.padding(top = DsDimens.S2).size(MmDetailDimens.NoteDot).clip(CircleShape).background(DsColors.T3))
                Text(note, style = DsType.Desc.copy(color = DsColors.T1), modifier = Modifier.weight(1f))
            }
        }
        val kids = m.children(n.id).size
        val meta = listOfNotNull(
            if (kids > 0) "$kids idea${if (kids == 1) "" else "s"} under it" else null,
            ago(n.updatedAt.ifEmpty { n.createdAt }).takeIf { it.isNotEmpty() }?.let { "edited $it" },
        ).joinToString(" · ")
        if (meta.isNotEmpty()) Text(meta, style = DsType.Meta)
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            DsFieldLabel("Media")
            val mine = ctx.media.filter { it.link?.nodeId == n.id }
            MediaStrip(mine, onOpen = { i -> ctx.view(mine to i) }, onAttach = { ctx.go(MindPopup.Files(n.id)) })
        }
        // The rows under a hairline, reaching S2 past the text at each side as the web's mm-acts, so their icons line up with it.
        Column(
            Modifier.fillMaxWidth().layout { m, c ->
                val out = DsDimens.S2.roundToPx()
                val p = m.measure(c.copy(minWidth = c.maxWidth + 2 * out, maxWidth = c.maxWidth + 2 * out))
                layout(c.maxWidth, p.height) { p.place(-out, 0) }
            }.drawBehind { drawLine(DsColors.Line, Offset(0f, 0f), Offset(size.width, 0f), DsDimens.Hairline.toPx()) }
                .padding(top = DsDimens.S2),
        ) {
            DsMenuItem("Edit", { editing = true }, icon = "pencil", tick = false)
            DsMenuItem("Add child", { ctx.onAddUnder(n.id) }, icon = "plus", tick = false)
            if (n.linkedTask != null || n.project != null && !cb.confined()) DsMenuItem("Unlink", { cb.onUnlink(n) }, icon = "unlink", tick = false)
            else DsMenuItem("Link / scope", { ctx.go(MindPopup.Link(n.id)) }, icon = "link", tick = false)
            DsMenuItem("Move", { ctx.go(MindPopup.Move(n.id)) }, icon = "move", tick = false)
            if (kids > 0) {
                val folded = n.id in ctx.collapsed
                DsMenuItem(if (folded) "Show the ideas under it" else "Fold the ideas under it", {
                    if (folded) ctx.collapsed.remove(n.id) else ctx.collapsed.add(n.id)
                }, icon = if (folded) "eye" else "eye-off", tick = false)
            }
            DsMenuItem("Send to a chat", { cb.onSend(n) }, icon = "send", tick = false)
            DsMenuItem("Delete", { ctx.go(MindPopup.Delete(n.id)) }, icon = "trash", tick = false, danger = true)
        }
    }
}

/** Edit: the idea's text and its notes, each with Remove, Add note, then Cancel and Save. */
@Composable
private fun IdeaEditor(ctx: MindDetailsCtx, n: MindNode, done: () -> Unit) {
    var text by remember(n.id) { mutableStateOf(n.text) }
    val notes = remember(n.id) { mutableStateListOf<String>().also { it.addAll(n.notes) } }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    // The idea and each note a field: in the phone's sheet, closing it with three changed (or any, with five) asks first (ruling 34).
    // Any change asks, as the web's details do (docs/design-system.md, "Not saved"), however few its fields.
    DsFormLeave(DsLeave.of(busy, listOf<Pair<Any?, Any?>>(n.text to text) + (0 until maxOf(n.notes.size, notes.size)).map { n.notes.getOrNull(it) to notes.getOrNull(it) }).let { it.copy(fields = maxOf(it.fields, 5)) })
    // Cancel closes the editor alone, back to the idea's details, as the web's (F74); closing the sheet asks first.
    val cancel = done
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(MmDetailDimens.Gap)) {
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            DsFieldLabel("Idea")
            DsTextArea(text, { text = it; error = null }, Modifier.fillMaxWidth(), minLines = 2, maxLines = 7)
        }
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            DsFieldLabel("Notes")
            notes.forEachIndexed { i, v ->
                Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                    DsTextArea(v, { notes[i] = it }, Modifier.weight(1f), placeholder = "Note…", minLines = 1, maxLines = 6)
                    DsIconButton("x", "Remove note", { notes.removeAt(i) }, row = true)
                }
            }
            DsButton("Add note", { notes.add("") }, small = true, variant = DsButtonVariant.Ghost, icon = "plus")
        }
        error?.let { DsFieldError(it) }
        DsFoot { tall ->
            DsButton("Cancel", cancel, tall, enabled = !busy)
            DsButton("Save", {
                val t = text.trim()
                if (t.isEmpty()) { error = "Idea text is required"; return@DsButton }
                // It stays open until the server has answered; refused, every word stays with the reason (F28).
                busy = true; error = null
                ctx.cb.onSave(n, t, notes.map { it.trim() }.filter { it.isNotEmpty() }) { why -> busy = false; if (why == null) done() else error = why }
            }, tall, variant = DsButtonVariant.Primary, icon = "check", busy = busy)
        }
    }
}

// ─── Link / scope ───

/**
 * Scope a top-level idea to a project, or link it to a task or subtask: the project (fixed to the one an idea above
 * gives it), "Scope to “x” (no task)", then a search and the board as a tree, each card with its subtasks under it.
 */
@Composable
internal fun LinkPicker(
    m: MindMap, n: MindNode, projects: List<ProjectSummary>, current: String?, boards: Map<String, Load<KanbanBoard>>,
    cb: MindMapCallbacks, phone: Boolean = dsPhone(), close: () -> Unit,
) = DsDialog(close, "Scope to a project, or link a task", phone = phone, closeButton = false) {
    // On the title's and the foot's edge, as every dialog's body (F56).
    Column(Modifier.padding(horizontal = DsDimens.S2)) {
        LinkPickerBody(m, n, projects, current, boards, cb, close)
        MindFoot("Cancel", close)
    }
}

/** A Mindmap dialog's foot, as the web's picker: its one button (Cancel, Close) at the end. */
@Composable
internal fun MindFoot(label: String, onClick: () -> Unit) = DsFoot(modifier = Modifier.padding(top = DsDimens.S2)) { DsButton(label, onClick, it) }

@Composable
internal fun LinkPickerBody(m: MindMap, n: MindNode, projects: List<ProjectSummary>, current: String?, boards: Map<String, Load<KanbanBoard>>, cb: MindMapCallbacks, close: () -> Unit) {
    val locked = n.parentId?.let { pid -> m.nodes.firstOrNull { it.id == pid }?.effectiveProject }
    var project by remember(n.id) { mutableStateOf(locked ?: current ?: projects.firstOrNull()?.alias.orEmpty()) }
    var q by remember { mutableStateOf("") }
    LaunchedEffect(project) { if (project.isNotEmpty()) cb.onNeedBoard(project) }
    fun name(p: String) = projects.firstOrNull { it.alias.equals(p, true) }?.name?.ifEmpty { null } ?: p
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
        if (locked != null) DsNote("Scoped to “${name(locked)}” (inherited from the idea above): only tasks in this project can be linked")
        else Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            DsFieldLabel("Project")
            DsSelect(project, projects.map { DsOption(it.alias, it.name.ifEmpty { it.alias }) }, { project = it }, Modifier.fillMaxWidth(), label = "Project")
        }
        if (project.isNotEmpty()) DsButton("Scope to “${name(project)}” (no task)", { cb.onScope(n, project); close() }, icon = "folder")
        Text("or link a specific task", style = DsType.Meta)
        DsSearchField(q, { q = it }, Modifier.fillMaxWidth(), placeholder = "Search tasks & subtasks…", height = dsFieldHeight())
        when (val b = boards[project]) {
            null, is Load.Loading -> Text("Loading…", style = DsType.Desc.copy(color = DsColors.T3))
            is Load.Failed -> DsFailed(b.message, { cb.onNeedBoard(project) })
            is Load.Ready -> {
                val s = q.trim()
                val rows = mutableListOf<Triple<DsTreeItem, String?, () -> Unit>>()
                for (t in b.value.tasks.filter { !it.deleted }) {
                    val todos = t.todos.filter { !it.deleted }
                    val hits = todos.filter { s.isEmpty() || it.text.contains(s, true) }
                    if (s.isNotEmpty() && !t.title.contains(s, true) && hits.isEmpty()) continue
                    rows += Triple(DsTreeItem("t:" + t.id, t.title, 0, icon = "kanban"), kanbanTitle(t.status)) { cb.onLink(n, project, t.id, null); close() }
                    for (d in if (s.isEmpty()) todos else hits) rows += Triple(DsTreeItem("d:" + t.id + ":" + d.id, d.text, 1, icon = if (d.done) "check-square" else "square"), null) { cb.onLink(n, project, t.id, d.id); close() }
                }
                if (rows.isEmpty()) Text("No matching tasks or subtasks", style = DsType.Desc.copy(color = DsColors.T3))
                else Column(Modifier.fillMaxWidth().semantics { contentDescription = "Tasks and subtasks" }) {
                    for ((item, tag, pick) in rows) DsTreeRow(item, onOpen = pick, end = tag?.let { { DsTag(it) } })
                }
            }
        }
    }
}

// ─── Move ───

/** The ideas it can go under, in the map's order, each at its depth (to 4): not itself, its own, or its parent. */
internal fun movePlaces(m: MindMap, n: MindNode): List<DsTreeItem> {
    val byId = m.nodes.associateBy { it.id }
    val banned = descendants(m, n.id).mapTo(HashSet()) { it.id } + n.id + listOfNotNull(n.parentId)
    val out = ArrayList<DsTreeItem>()
    fun walk(parent: String?, level: Int) {
        if (level > 64) return
        for (o in m.nodes) {
            val p = o.parentId?.takeIf { byId[it] != null }
            if (p != parent) continue
            if (o.id !in banned) out += DsTreeItem(o.id, o.text, level.coerceAtMost(4), icon = "mindmap")
            walk(o.id, level + 1)
        }
    }
    walk(null, 0)
    return out
}

/** Move: up, down, to the top level, or under another idea, found by a search over a tree. */
@Composable
internal fun MovePicker(m: MindMap, n: MindNode, cb: MindMapCallbacks, phone: Boolean = dsPhone(), close: () -> Unit) {
    val t = n.text.ifBlank { "Untitled" }
    DsDialog(close, "Move “${if (t.length > 40) t.take(39) + "…" else t}”", phone = phone, closeButton = false) {
        Column(Modifier.padding(horizontal = DsDimens.S2)) {
            MovePickerBody(m, n, cb, close)
            MindFoot("Cancel", close)
        }
    }
}

@Composable
internal fun MovePickerBody(m: MindMap, n: MindNode, cb: MindMapCallbacks, close: () -> Unit) {
    val siblings = m.nodes.filter { it.parentId == n.parentId }
    val i = siblings.indexOfFirst { it.id == n.id }
    var q by remember { mutableStateOf("") }
    val places = remember(m, n.id) { movePlaces(m, n) }
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        Column(Modifier.fillMaxWidth()) {
            if (i > 0) DsMenuItem("Move up", { cb.onMove(n, n.parentId, i - 1); close() }, icon = "chevron-up", tick = false)
            if (i in 0 until siblings.size - 1) DsMenuItem("Move down", { cb.onMove(n, n.parentId, i + 1); close() }, icon = "chevron-down", tick = false)
            if (n.parentId != null) DsMenuItem("Make it a top-level idea", { cb.onMove(n, null, null); close() }, icon = "arrow-up", tick = false)
        }
        DsFieldLabel("Put it under")
        DsSearchField(q, { q = it }, Modifier.fillMaxWidth(), placeholder = "Search ideas…", height = dsFieldHeight())
        val s = q.trim()
        val rows = if (s.isEmpty()) places else places.filter { it.name.contains(s, true) }.map { it.copy(level = 0) }
        if (places.isEmpty()) Text("No other idea to put it under", style = DsType.Desc.copy(color = DsColors.T3))
        else Column(Modifier.fillMaxWidth().semantics { contentDescription = "Put it under" }) {
            for (r in rows) DsTreeRow(r, onOpen = { m.nodes.firstOrNull { it.id == r.key }?.let { cb.onMove(n, it.id, null) }; close() })
        }
    }
}

// ─── Send to a chat ───

/** Send to a chat: the project's chats; the idea's reference goes into the chosen one's message box, and it opens. */
@Composable
internal fun MindSendSheet(n: MindNode, onDone: () -> Unit) {
    val api = LocalAppServices.current.api
    val nav = LocalNavigator.current
    val ctx = LocalContext.current
    var chats by remember { mutableStateOf<Load<List<Pane>>>(Load.Loading) }
    val project = n.effectiveProject
    LaunchedEffect(project) {
        chats = try { Load.Ready(api.chats.list().filter { project == null || it.project.equals(project, true) }) } catch (e: ApiException) { Load.Failed(errorText(e)) }
    }
    val text = PaneDrop.formatRef("mindmap", n.id)
    DsBottomSheet(onDone, title = "Send to a chat", description = "It goes into the chat's message box, to send from there.") {
        when (val c = chats) {
            is Load.Loading -> DsLoading(fill = false)
            is Load.Failed -> DsFailed(c.message, null)
            is Load.Ready -> if (c.value.isEmpty()) DsEmpty(if (project == null) "No chats" else "No chats in this project", icon = "message-square", fill = false)
            else for (p in c.value) DsListRow(
                p.title.ifBlank { "Chat" }, lead = { DsIcon("message-square", size = DsDimens.IconRow, tint = DsColors.T3) },
                onClick = {
                    val host = runCatching { java.net.URI(api.transport.baseUrl).host }.getOrNull().orEmpty()
                    val box = ChatDrafts.of(ctx, host).Composer(p.id)
                    val had = box.load()
                    box.save(if (had.isBlank()) text else had.trimEnd() + " " + text)
                    onDone()
                    nav.chat(p.id)
                },
            )
        }
    }
}

// ─── Help ───

/** A help picture: boxes (column, row, words, "new" or "held"), the lines between them (from, to, dashed), the note under. */
class MindDiagram(val boxes: List<Triple<Int, Int, String>>, val kinds: List<String>, val links: List<Triple<Int, Int, Boolean>>, val note: String)

private fun dia(boxes: List<List<Any>>, links: List<List<Any>>, note: String) = MindDiagram(
    boxes.map { Triple(it[0] as Int, it[1] as Int, it[2] as String) }, boxes.map { (it.getOrNull(3) as? String).orEmpty() },
    links.map { Triple(it[0] as Int, it[1] as Int, it.size > 2) }, note,
)

/** One row of the help: its keys ("Ctrl+Enter", a word in quotes, several split by |), what it does, a picture. */
class MindHelpRow(val keys: String, val words: String, val picture: MindDiagram? = null)

private val TRIP = listOf(listOf(0, 1, "Trip"), listOf(1, 0, "Flights"), listOf(1, 1, "Hotel"))

/** The help's groups, as the web's helpRows: Touch first on a touch screen. */
val MIND_HELP: List<Pair<String, List<MindHelpRow>>> = listOf(
    "Touch" to listOf(
        MindHelpRow("\"Tap\"", "Select an idea: its actions show in the bar at the foot (Edit, Add under it, Details, Fold, Move, Delete)."),
        MindHelpRow("\"Tap again\"", "Edit the selected idea where it is. Tap elsewhere to save."),
        MindHelpRow("\"Hold, then drag\"", "Move an idea: onto another to put it under it, onto an edge to put it before or after, onto empty map for the top level, onto a chat or terminal for its reference."),
        MindHelpRow("\"Pinch\"", "Zoom around your fingers. The buttons at the corner zoom in, out, and fit the whole map."),
        MindHelpRow("\"add idea\"", "The dashed box under an idea starts a new idea under it. While typing, the two buttons in the box save and start the next one at its level, or one under it."),
    ),
    "Adding ideas" to listOf(
        MindHelpRow("\"Add idea\"", "Start a new top-level idea, typed in place. A dashed \"add idea\" box starts one under that idea."),
        MindHelpRow("Enter", "Save it and stop adding. The idea stays selected."),
        MindHelpRow("Ctrl+Enter", "Save it and start the next idea at the same level.",
            dia(TRIP + listOf(listOf(1, 2, "next idea", "new")), listOf(listOf(0, 1), listOf(0, 2), listOf(0, 3, 1)), "You typed \"Hotel\" and pressed Ctrl+Enter: the next box opens below it, under the same parent.")),
        MindHelpRow("Tab", "Save it and start an idea nested under it.",
            dia(TRIP + listOf(listOf(2, 1, "nested idea", "new")), listOf(listOf(0, 1), listOf(0, 2), listOf(2, 3, 1)), "You typed \"Hotel\" and pressed Tab: the next box opens one level in, under \"Hotel\".")),
        MindHelpRow("Shift+Tab", "Save it and start an idea one level out, beside its parent. From the top level, a new top-level idea.",
            dia(listOf(listOf(0, 0, "Trip"), listOf(1, 0, "Hotel"), listOf(2, 0, "Near beach"), listOf(1, 1, "next idea", "new")), listOf(listOf(0, 1), listOf(1, 2), listOf(0, 3, 1)), "You typed \"Near beach\" and pressed Shift+Tab: the next box steps back out, beside \"Hotel\".")),
        MindHelpRow("Shift+Enter", "A new line inside the idea."),
        MindHelpRow("Esc", "Close the box without saving what is in it. Clicking elsewhere does the same."),
    ),
    "Editing" to listOf(
        MindHelpRow("\"Click\"", "Edit the idea where it is. It opens to about seven lines, then scrolls."),
        MindHelpRow("Enter", "Save the edit and stop. Clicking elsewhere saves it too."),
        MindHelpRow("Ctrl+Enter", "Save the edit and start the next idea at the same level, as when adding."),
        MindHelpRow("Esc", "Throw the edit away; the idea reads as it did."),
        MindHelpRow("Tab|Shift+Tab", "Save the edit and carry on adding: nested under it, or one level out."),
        MindHelpRow("\"Double-click\"", "Open the details beside the map: notes, the link to a task, media, move, delete."),
    ),
    "Moving about" to listOf(
        MindHelpRow("Ctrl+Shift+Up|Ctrl+Shift+Down", "The idea above or below on the same level, carrying on into the next parent when one runs out.",
            dia(listOf(listOf(0, 0, "Trip"), listOf(1, 0, "Hotel", "held"), listOf(0, 1, "Work"), listOf(1, 1, "Budget", "new")), listOf(listOf(0, 1), listOf(2, 3)), "From \"Hotel\", Ctrl+Shift+Down goes to \"Budget\": the next idea on that level, though it belongs to \"Work\".")),
        MindHelpRow("Ctrl+Shift+Left", "Its parent."),
        MindHelpRow("Ctrl+Shift+Right", "The middle idea under it (the earlier of the two middles when there is an even number); a folded idea unfolds.",
            dia(listOf(listOf(0, 1, "Trip", "held"), listOf(1, 0, "Flights"), listOf(1, 1, "Hotel", "new"), listOf(1, 2, "Visa")), listOf(listOf(0, 1), listOf(0, 2), listOf(0, 3)), "From \"Trip\", Ctrl+Shift+Right lands on \"Hotel\", the middle of its three.")),
        MindHelpRow("Enter", "With an idea selected: edit it. Enter again saves. While editing, Ctrl+Shift and an arrow saves and takes the editing with you."),
        MindHelpRow("Ctrl+Enter|Tab|Shift+Tab", "With an idea selected and nothing being typed, these start a new idea as they do while typing: at its level, nested under it, or one level out."),
        MindHelpRow("Esc", "Let go of the selection. A click anywhere that is not an idea does the same."),
        MindHelpRow("Delete", "With an idea selected: its edge turns red and says what would go. Press Delete again within 3 seconds to delete the idea and everything under it. Any other key or a click cancels.",
            dia(listOf(listOf(0, 0, "Trip"), listOf(1, 0, "Hotel", "held"), listOf(2, 0, "Near beach"), listOf(1, 1, "Visa")), listOf(listOf(0, 1), listOf(1, 2), listOf(0, 3)), "With \"Hotel\" selected, Delete twice removes \"Hotel\" and \"Near beach\". \"Visa\" stays.")),
    ),
    "Moving ideas" to listOf(
        MindHelpRow("\"Drag onto an idea\"", "It becomes a child of that idea.",
            dia(listOf(listOf(0, 0, "Trip"), listOf(1, 0, "Hotel"), listOf(0, 1, "Visa", "held"), listOf(1, 1, "Visa", "new")), listOf(listOf(0, 1), listOf(0, 3, 1)), "Drop \"Visa\" on the middle of \"Trip\": it moves under \"Trip\".")),
        MindHelpRow("\"Drag to the edge of an idea\"", "Dropped on the top or bottom edge of an idea, it goes just before or after it. A gap opens where it will land.",
            dia(listOf(listOf(0, 1, "Trip"), listOf(1, 0, "Visa", "new"), listOf(1, 1, "Flights"), listOf(1, 2, "Hotel")), listOf(listOf(0, 1, 1), listOf(0, 2), listOf(0, 3)), "Drop \"Visa\" on the top edge of \"Flights\": it becomes the one before it.")),
        MindHelpRow("\"Drag onto empty map\"", "It becomes a top-level idea."),
        MindHelpRow("\"Drag onto a chat or terminal\"", "Puts a reference to the idea in the message."),
        MindHelpRow("\"Move\"", "In the details: move it up or down, make it a top-level idea, or put it under another idea."),
    ),
    "Looking around" to listOf(
        MindHelpRow("Ctrl+Scroll|\"pinch\"", "Zoom, around the pointer."),
        MindHelpRow("Ctrl++|Ctrl+−", "Zoom in or out, about the middle of the map (also while typing)."),
        MindHelpRow("\"Fit\"", "Zoom so the whole map is in view."),
        MindHelpRow("+|−", "With an idea selected: + unfolds what is under it, − folds it away."),
        MindHelpRow("\"Fold button\"", "The small button on an idea folds or unfolds what is under it; folded, it says how many are under it.",
            dia(listOf(listOf(0, 0, "Trip  2", "held"), listOf(1, 0, "Flights"), listOf(1, 1, "Hotel")), listOf(listOf(0, 1, 1), listOf(0, 2, 1)), "Folded, \"Trip\" keeps its ideas but hides them until you unfold it.")),
        MindHelpRow("\"Hover\"", "Shows the whole of a long idea."),
        MindHelpRow("\"Filter ideas\"", "Lights up the ideas that match (their text, notes or linked task) and dims the rest; the count says how many."),
        MindHelpRow("\"Projects\"", "Hide the ideas of a project (and everything under them); \"N hidden\" says how many are out of view, Show all brings them back."),
        MindHelpRow("\"Show finished\"", "Off: ideas linked to a card in Done, or to a ticked subtask, are hidden with what is under them."),
    ),
)

/** Help, "Mindmap shortcuts": the gestures first (a keyboard's keys after, for one plugged in), pictures under some rows. */
@Composable
internal fun MindHelpSheet(phone: Boolean = dsPhone(), onDone: () -> Unit) {
    val open = remember { mutableStateListOf<String>() }
    val all = MIND_HELP.flatMap { (g, rows) -> rows.filter { it.picture != null }.map { g + "/" + it.keys } }
    DsDialog(onDone, "Mindmap shortcuts", phone = phone, closeButton = false, headAction = { MindHelpAll(open, all) }) {
        Column(Modifier.padding(horizontal = DsDimens.S2)) {
            MindHelpBody(open, all, phone)
            MindFoot("Close", onDone)
        }
    }
}

/** Show all pictures, or Hide all once they are all open. */
@Composable
internal fun MindHelpAll(open: MutableList<String>, all: List<String>) {
    val shut = all.any { it !in open }
    DsButton(if (shut) "Show all pictures" else "Hide all pictures", { if (shut) { open.clear(); open.addAll(all) } else open.clear() }, small = true, variant = DsButtonVariant.Ghost)
}

@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
internal fun MindHelpBody(open: MutableList<String>, all: List<String>, phone: Boolean) {
    // Show all pictures stands in the head, beside the title (MindHelpAll, the web's mm-help__all).
    Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S4)) {
        for ((group, rows) in MIND_HELP) Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S05)) {
            DsFieldLabel(group)
            for (r in rows) {
                val key = group + "/" + r.keys
                val on = key in open
                val tap = if (r.picture != null) Modifier.clickable(onClickLabel = if (on) "Hide the picture" else "Show the picture") { if (on) open.remove(key) else open.add(key) } else Modifier
                @Composable fun Words(m: Modifier) = Text(r.words, style = DsType.Desc.copy(fontSize = DsType.Control.fontSize, color = DsColors.T2), modifier = m)
                @Composable fun More() { if (r.picture != null) DsIcon("chevron-right", size = MmDetailDimens.HelpMoreIcon, tint = DsColors.T3, modifier = Modifier.padding(top = DsDimens.S1).rotate(if (on) 90f else 0f)) }
                if (phone) Column(tap.fillMaxWidth().padding(vertical = DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
                    HelpKeys(r.keys, Modifier)
                    Row { Words(Modifier.weight(1f)); More() }
                } else Row(tap.fillMaxWidth().padding(vertical = DsDimens.S1), horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                    HelpKeys(r.keys, Modifier.width(MmDetailDimens.HelpKeysW))
                    Words(Modifier.weight(1f)); More()
                }
                if (on && r.picture != null) HelpPicture(r.picture, Modifier.padding(start = if (phone) 0.dp else MmDetailDimens.HelpKeysW + DsDimens.S3, bottom = DsDimens.S3))
            }
        }
    }
}

/** The keys: each combination's keycaps joined by "+", the words in a chip, "or" between. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun HelpKeys(keys: String, modifier: Modifier) {
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S1), itemVerticalAlignment = Alignment.CenterVertically) {
        val small = DsType.Meta.copy(fontSize = DsType.MonoSmall.fontSize, color = DsColors.T3)
        keys.split("|").forEachIndexed { i, one ->
            if (i > 0) Text("or", style = small)
            if (one.startsWith("\"")) Text(
                one.replace("\"", ""), style = DsType.Meta.copy(color = DsColors.T1),
                modifier = Modifier.clip(DsDimens.ShapeCtl).background(DsColors.Bg2).padding(horizontal = DsDimens.S2, vertical = DsDimens.Hairline),
            ) else Row(verticalAlignment = Alignment.CenterVertically) {
                val parts = if (one == "Ctrl++") listOf("Ctrl", "+") else one.split("+")
                parts.forEachIndexed { j, p ->
                    if (j > 0) Text("+", style = small, modifier = Modifier.padding(horizontal = DsDimens.S05))
                    DsKeycap(p)
                }
            }
        }
    }
}

/** A help picture: boxes in columns and rows, curves between them, the new one in the accent, the held one dashed. */
@Composable
private fun HelpPicture(d: MindDiagram, modifier: Modifier) {
    val k = MmDetailDimens
    val cols = d.boxes.maxOf { it.first } + 1
    val rows = d.boxes.maxOf { it.second } + 1
    val w = k.DiaPad * 2 + (cols - 1) * k.DiaCol + k.DiaBoxW
    val h = k.DiaPad * 2 + (rows - 1) * k.DiaRow + k.DiaBoxH
    val measure = rememberTextMeasurer()
    val word = DsType.Meta.copy(fontSize = k.DiaText, fontWeight = FontWeight.SemiBold)
    Column(modifier, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        Canvas(Modifier.size(w.dp, h.dp).semantics { contentDescription = d.note }) {
            val u = density
            fun bx(i: Int) = (k.DiaPad + d.boxes[i].first * k.DiaCol) * u
            fun by(i: Int) = (k.DiaPad + d.boxes[i].second * k.DiaRow) * u
            val bw = k.DiaBoxW * u
            val bh = k.DiaBoxH * u
            for ((a, b, dash) in d.links) {
                val x1 = bx(a) + bw; val y1 = by(a) + bh / 2; val x2 = bx(b); val y2 = by(b) + bh / 2; val mx = (x1 + x2) / 2
                val p = Path().apply { moveTo(x1, y1); cubicTo(mx, y1, mx, y2, x2, y2) }
                drawPath(p, DsColors.Line2, style = Stroke(k.DiaLine * u, pathEffect = if (dash) PathEffect.dashPathEffect(floatArrayOf(k.DiaDash * u, k.DiaDash * u)) else null))
            }
            d.boxes.forEachIndexed { i, box ->
                val kind = d.kinds[i]
                val tl = Offset(bx(i), by(i))
                val r = CornerRadius(k.DiaRound * u)
                drawRoundRect(if (kind == "new") DsColors.Bg3 else DsColors.Bg2, tl, Size(bw, bh), r)
                drawRoundRect(
                    if (kind.isEmpty()) DsColors.Line2 else DsColors.Accent, tl, Size(bw, bh), r,
                    style = Stroke(
                        (if (kind.isEmpty()) k.DiaEdge else k.DiaLine) * u,
                        pathEffect = if (kind == "held") PathEffect.dashPathEffect(floatArrayOf(k.DiaHeldOn * u, k.DiaHeldOff * u)) else null,
                    ),
                )
                val t = measure.measure(box.third, word.copy(color = if (kind.isEmpty()) DsColors.T2 else DsColors.T1), maxLines = 1)
                drawText(t, topLeft = Offset(tl.x + (bw - t.size.width) / 2, tl.y + (bh - t.size.height) / 2))
            }
        }
        Text(d.note, style = DsType.Meta.copy(color = DsColors.T3))
    }
}
