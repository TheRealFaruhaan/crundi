package mv.obitech.crundi.ui.chats

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.model.ChatIcon
import mv.obitech.crundi.ui.components.errorOrUnsupported
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.ds.DsSheetGroup
import mv.obitech.crundi.ui.ds.DsTextField
import mv.obitech.crundi.ui.ds.dsFocusRing
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/**
 * The chat icon picker (build spec 3, 3.13; I3), the web's crundi-chat-icons.js:
 * from "Icon…" in a chat's "…" (and a terminal's), a popover titled "Chat icon"
 * (a bottom sheet on a phone) with a search field, the icons picked last on
 * this device ("Recent"), then Work, Topics and Status, and "No icon" at its
 * foot. Cells are 44 (a finger's reach), the chat's current icon on --bg3 with
 * a --line-2 ring. No colour choice (O8): the icon takes the text's colour.
 *
 * [ChatIconSheet] draws it and says what was picked; [ChatIconPicker] is the
 * live one, which posts the choice (POST …/icon, capability "chat-icons"),
 * keeps Recent and shows a refusal in the popover. Nothing here runs on a clock.
 */
object ChatIconWords {
    /** Each icon's name in words: its label for a screen reader, and what the search finds. The web's LABELS, the same. */
    val LABELS: Map<String, String> = linkedMapOf(
        "code" to "Code", "bug" to "Bug", "rocket" to "Launch", "flask" to "Test", "book" to "Docs", "pen-tool" to "Design",
        "database" to "Data", "server" to "Server", "tag" to "Release", "shield" to "Security", "git-branch" to "Branch",
        "terminal" to "Terminal", "cpu" to "Hardware", "cloud" to "Cloud", "package" to "Package", "tool" to "Tools",
        "message-square" to "Chat", "lightbulb" to "Idea", "music" to "Music", "film" to "Film", "image" to "Pictures",
        "dollar-sign" to "Money", "shopping-bag" to "Shopping", "home" to "Home", "send" to "Travel", "heart" to "Health",
        "smile" to "Kids", "gamepad" to "Games", "globe" to "Web", "calendar" to "Plans", "users" to "People", "mail" to "Mail",
        "star" to "Star", "flag" to "Flag", "pin" to "Pin", "alert-triangle" to "Warning", "check" to "Done", "clock" to "Waiting",
        "eye" to "Watch", "zap" to "Quick",
    )

    fun label(id: String): String = LABELS[id] ?: id

    private fun groupOf(id: String): String = ChatIcons.GROUPS.firstOrNull { id in it.icons }?.name.orEmpty()

    /** The ids a search finds, in the picker's order: every word of it begins a word of the icon's name, its id or its group. */
    fun matches(query: String): List<String> {
        val words = query.lowercase().split(Regex("[^a-z0-9]+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return ChatIcons.ALL
        return ChatIcons.ALL.filter { id ->
            val hay = "${label(id)} ${id.replace('-', ' ')} ${groupOf(id)}".lowercase().split(Regex("[^a-z0-9]+"))
            words.all { w -> hay.any { it.startsWith(w) } }
        }
    }
}

/** The icons picked last on this device, newest first (six at most), as the web keeps them per browser. */
object ChatIconRecent {
    private const val PREFS = "chat_icons"
    private const val KEY = "recent"
    const val MAX = 6

    /** [raw] as stored: only icons, each once, six at most. */
    fun clean(raw: List<String>): List<String> = raw.filter { ChatIcons.known(it) }.distinct().take(MAX)

    fun list(ctx: Context): List<String> =
        clean(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "").orEmpty().split(',').map { it.trim() })

    fun add(ctx: Context, id: String) {
        if (!ChatIcons.known(id)) return
        val next = clean(listOf(id) + list(ctx))
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, next.joinToString(",")).apply()
    }
}

/**
 * The picker itself. [current] is the chat's icon (null or an empty name: none);
 * [onPick] gets a name, or "" for "No icon". [error] is a refusal to show above
 * the icons ([onClearError] closes it); [busy] while a choice is on its way.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ChatIconSheet(
    expanded: Boolean,
    current: ChatIcon?,
    onPick: (String) -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    recent: List<String> = emptyList(),
    busy: Boolean = false,
    error: String? = null,
    onClearError: () -> Unit = {},
    initialQuery: String = "",
) {
    if (!expanded) return
    DsTheme {
        DsPopover(expanded = true, onDismiss = onDismiss, title = "Chat icon", modifier = modifier) {
            ChatIconBody(current, onPick, recent, busy, error, onClearError, initialQuery)
        }
    }
}

/** What the picker holds, under its title: the popover's (or the sheet's) body. On its own it is for pictures at tablet width. */
@Composable
fun ColumnScope.ChatIconBody(
    current: ChatIcon?,
    onPick: (String) -> Unit,
    recent: List<String> = emptyList(),
    busy: Boolean = false,
    error: String? = null,
    onClearError: () -> Unit = {},
    initialQuery: String = "",
) {
    var query by rememberSaveable { mutableStateOf(initialQuery) }
    val now = current?.name.orEmpty().takeIf { ChatIcons.known(it) }.orEmpty()
    DsTextField(
        query, { query = it },
        Modifier.fillMaxWidth().padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, bottom = DsDimens.S1)),
        placeholder = "Search icons", leadingIcon = "search",
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        // Done picks the first icon the search found.
        keyboardActions = KeyboardActions(onDone = { ChatIconWords.matches(query).firstOrNull()?.let { if (!busy) onPick(it) } }),
    )
    if (error != null) DsAlertLine(error, onClearError, Modifier.fillMaxWidth().padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S1)))
    val q = query.trim()
    if (q.isNotEmpty()) {
        val found = ChatIconWords.matches(q)
        if (found.isEmpty()) {
            Text("Nothing matches \u201c$q\u201d", style = DsType.Desc, modifier = Modifier.fillMaxWidth().padding(PaddingValues(horizontal = DsDimens.S2, vertical = DsDimens.S3)))
        } else Cells(found, now, busy, onPick)
    } else {
        val rec = ChatIconRecent.clean(recent)
        if (rec.isNotEmpty()) { DsSheetGroup("Recent", padH = DsDimens.S2); Cells(rec, now, busy, onPick) }
        for (g in ChatIcons.GROUPS) { DsSheetGroup(g.name, padH = DsDimens.S2); Cells(g.icons, now, busy, onPick) }
    }
    DsMenuSeparator()
    Box(Modifier.padding(PaddingValues(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S2))) {
        DsButton("No icon", { onPick("") }, variant = DsButtonVariant.Ghost, small = true, enabled = !busy)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ColumnScope.Cells(ids: List<String>, current: String, busy: Boolean, onPick: (String) -> Unit) {
    FlowRow(
        Modifier.fillMaxWidth().padding(PaddingValues(horizontal = DsDimens.S2, vertical = DsDimens.S1)),
        horizontalArrangement = Arrangement.spacedBy(DsDimens.S1),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S1),
    ) {
        for (id in ids) Cell(id, id == current, !busy) { onPick(id) }
    }
}

/** One icon: 44 square (a finger's reach), radius 8; the current one on --bg3 with a --line-2 ring; a focus ring from a keyboard. */
@Composable
private fun Cell(id: String, on: Boolean, enabled: Boolean, onClick: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    val label = ChatIconWords.label(id)
    Box(
        Modifier
            .size(DsDimens.Touch)
            .dsFocusRing(focused, DsDimens.ShapeCtl)
            .background(if (on) DsColors.Bg3 else DsColors.Bg2, DsDimens.ShapeCtl)
            .then(if (on) Modifier.border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl) else Modifier)
            .clickable(interactionSource = src, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label; selected = on },
        contentAlignment = Alignment.Center,
    ) {
        DsIcon(id, size = DsDimens.IconSheet, tint = if (on) DsColors.T1 else DsColors.T2)
    }
}

/**
 * The live picker for one chat (or a Claude terminal, [terminal]): posts the
 * choice, keeps Recent, says a refusal in the popover ("This server does not
 * support it" on a server without the route), and closes when it is saved.
 * The chat's header and lists follow from the server's events.
 */
@Composable
fun ChatIconPicker(
    chatId: String,
    current: ChatIcon?,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    terminal: Boolean = false,
) {
    val ctx = LocalContext.current
    val api = LocalAppServices.current.api
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val recent = remember { ChatIconRecent.list(ctx) }
    ChatIconSheet(
        expanded = true, current = current, onDismiss = onDismiss, modifier = modifier, recent = recent, busy = busy, error = error,
        onClearError = { error = null },
        onPick = { name ->
            if (name == current?.name.orEmpty()) { onDismiss(); return@ChatIconSheet }
            busy = true; error = null
            scope.launch {
                try {
                    if (terminal) api.terminals.setIcon(chatId, name) else api.chats.setIcon(chatId, name)
                    if (name.isNotEmpty()) ChatIconRecent.add(ctx, name)
                    busy = false
                    onDismiss()
                } catch (e: Exception) {
                    busy = false
                    error = errorOrUnsupported(e)
                }
            }
        },
    )
}
