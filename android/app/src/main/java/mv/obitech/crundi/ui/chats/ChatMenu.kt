package mv.obitech.crundi.ui.chats

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsBottomHeight
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.components.CrundiTextField
import mv.obitech.crundi.ui.components.DialogCard
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsSheetInfo
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsTheme

/** The models a chat can switch to, as the desktop's picker. */
val MODELS = listOf("" to "Default", "opus" to "Opus", "sonnet" to "Sonnet", "haiku" to "Haiku")

/**
 * The body of the rename dialog (chats and terminals). [onLetClaude]: the
 * title is held (the person typed it, or nobody knows who did), so "Let
 * Claude name it" is offered under the box (TitleBy.kt).
 */
@Composable
fun RenameCard(what: String, value: String, onValue: (String) -> Unit, onSave: () -> Unit, onDismiss: () -> Unit, modifier: Modifier = Modifier, onLetClaude: (() -> Unit)? = null) {
    DialogCard("Rename $what", modifier, confirm = "Rename", onConfirm = onSave, onDismiss = onDismiss) {
        CrundiTextField(value, { onValue(it.take(80)) }, placeholder = "Name", modifier = Modifier.fillMaxWidth())
        Text("${value.length}/80", style = CrundiType.Meta, modifier = Modifier.align(Alignment.End))
        onLetClaude?.let { LetClaudeName(it) }
    }
}

/**
 * One row of a chat's "…" sheet. [value] is shown at the row's end (the
 * secrets count); [armed] makes it a row that asks for a second tap: the
 * first tap turns its words into [armed] for 3 s, in the armed look (--bad
 * on --bad-dim), and the second does it (Stop Claude, Close chat). [detail] says more for a screen reader and
 * the tests; the sheet's rows are one line.
 */
@Immutable
data class ChatMenuRow(
    val label: String,
    val icon: String,
    val danger: Boolean = false,
    val detail: String? = null,
    val value: String? = null,
    val armed: String? = null,
    /** A row that opens a sheet of its own in the same place (Text size): its title and rows, read fresh each time. */
    val sub: (() -> Pair<String, List<ChatMenuRow>>)? = null,
    /** A row of such a sheet that does its thing and leaves the sheet open (A− and A+). */
    val stay: Boolean = false,
    /** A line of information, not a row to press (the web's .shl-sheet__info): "Planning" where no pill says it. */
    val info: Boolean = false,
    val onClick: () -> Unit,
)

/**
 * The text size of a chat outside a workbench pane (the bubble, a chat full screen), as the compact chat page's:
 * in px from a 13 base, 10 to 20, one for the phone, kept across launches. Inside a pane the pane's own A−/A+
 * applies instead.
 */
object ChatTextSize {
    const val BASE = 13
    const val MIN = 10
    const val MAX = 20
    private var loaded = false
    private var stateHolder = mutableIntStateOf(BASE)
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("crundi.chat", Context.MODE_PRIVATE)
    /** The size now, read once from the phone's settings. */
    fun px(ctx: Context): Int {
        if (!loaded) { loaded = true; stateHolder.intValue = prefs(ctx).getInt("textPx", BASE).coerceIn(MIN, MAX) }
        return stateHolder.intValue
    }
    fun set(ctx: Context, px: Int) {
        val v = px.coerceIn(MIN, MAX)
        stateHolder.intValue = v
        prefs(ctx).edit().putInt("textPx", v).apply()
    }
    /** The scale over the phone's own font size. */
    fun scale(ctx: Context): Float = px(ctx) / BASE.toFloat()
}

/**
 * The actions of a chat's "…" sheet, in the bubble and full screen: one list
 * with the compact chat page (Q20), each row only where it applies, in this
 * order: "Planning" in the pill's words where no pill is drawn ([planInfo], a line
 * of information, then a line), Show the plan, Secrets for this chat (count), Text size (outside a
 * pane), Rename, Let Claude name it, Open as a bubble (not in the bubble),
 * Bring changes back, Ask on the side, Stop Claude (two taps), Open in Crundi
 * (the bubble only), Put the bubble away (the bubble only), Put away (end its
 * Claude, keep it to resume), Close chat (two taps, last, --bad).
 */
fun chatMenu(
    c: Pane?,
    inBubble: Boolean,
    rename: () -> Unit,
    bubble: () -> Unit,
    park: () -> Unit,
    close: () -> Unit,
    openInMain: (() -> Unit)? = null,
    stop: (() -> Unit)? = null,
    secrets: (() -> Unit)? = null,
    secretGrants: Int = 0,
    aside: (() -> Unit)? = null,
    plan: (() -> Unit)? = null,
    letClaude: (() -> Unit)? = null,
    pull: (() -> Unit)? = null,
    putBubbleAway: (() -> Unit)? = null,
    /** The chat's text size in px and a way to set it (Text size: A−, A+, Reset); null where the pane's own applies. */
    textPx: (() -> Int)? = null,
    setTextPx: ((Int) -> Unit)? = null,
    /** What the folded plan pill says while Claude works a plan out (F334), first, as the web's info row. */
    planInfo: String? = null,
): List<ChatMenuRow> = buildList {
    // Asleep there is no Claude to rename or put away; it can still be closed for good.
    val asleep = ChatSleep.asleep(c)
    // One order for every client (the web's C2, the compact page's ROWS): the header's own tools (the plan,
    // Secrets, Text size), then Q11's (Rename, Let Claude name it, Open as a bubble, Bring changes back), then the rest, Close last.
    planInfo?.let { add(ChatMenuRow(it, "", info = true) {}) }
    plan?.let { add(ChatMenuRow("Show the plan", "list", onClick = it)) }
    // The header has no lock any more: the secrets are always a row here (ChatSecrets.kt).
    secrets?.let {
        add(ChatMenuRow(
            "Secrets for this chat", "key",
            value = secretGrants.takeIf { n -> n > 0 }?.toString(),
            detail = if (secretGrants > 0) "$secretGrants pre-authorised. Revoke, or add more" else "Let it run commands with a secret without asking for the PIN",
            onClick = it,
        ))
    }
    // Text size, as the compact page's: "13 px", opening A− Smaller, A+ Larger and Reset to 13 px.
    if (textPx != null && setTextPx != null) {
        add(ChatMenuRow("Text size", "type", value = "${textPx()} px", sub = {
            val now = textPx()
            "Text size \u00B7 $now px" to listOf(
                ChatMenuRow("A\u2212 Smaller", "minus", stay = true) { setTextPx(textPx() - 1) },
                ChatMenuRow("A+ Larger", "plus", stay = true) { setTextPx(textPx() + 1) },
                ChatMenuRow("Reset to ${ChatTextSize.BASE} px", "rotate-ccw", stay = true) { setTextPx(ChatTextSize.BASE) },
            )
        }) {})
    }
    if (!asleep) add(ChatMenuRow("Rename", "pencil", onClick = rename))
    // The title is held (TitleBy): give it back to Claude.
    if (!asleep) letClaude?.let { add(ChatMenuRow("Let Claude name it", "zap", detail = "Claude names it again as the chat goes on", onClick = it)) }
    if (!inBubble) add(ChatMenuRow("Open as a bubble", "layers", detail = "Keep it floating over other apps", onClick = bubble))
    // A chat on a PC: its changes, brought back to the server (PcPull.kt).
    pull?.let { add(ChatMenuRow("Bring changes back", "download", detail = "From the PC this chat runs on", onClick = it)) }
    // A question answered from the conversation without adding to it (ChatSummaries.kt).
    aside?.let { add(ChatMenuRow("Ask on the side", "message-square", onClick = it)) }
    stop?.let { add(ChatMenuRow("Stop Claude", "stop", detail = "Interrupt the turn it is on", armed = "Tap again to stop Claude", onClick = it)) }
    if (inBubble) openInMain?.let { add(ChatMenuRow("Open in Crundi", "external-link", onClick = it)) }
    if (inBubble) putBubbleAway?.let { add(ChatMenuRow("Put the bubble away", "minimize", onClick = it)) }
    if (!asleep) add(ChatMenuRow("Put away", "archive", detail = "End its Claude now and keep it to resume later", onClick = park))
    // A factory's chat lives as long as its run: the server refuses to close it.
    if (c?.factory == null || c.factory.role.isEmpty()) add(ChatMenuRow("Close chat", "x", danger = true, detail = "Its Claude ends now. The conversation stays on the server", armed = "Tap again to close the chat", onClick = close))
}

/**
 * A chat's "…" sheet (the compact chat page's #cp-sheet): the chat's title,
 * then [rows] as sheet rows. A row is done as it is tapped and the sheet
 * goes; a row that asks for a second tap ([ChatMenuRow.armed]) says so first
 * and waits 3 s for it. Drawn in the window (as the chat's other sheets,
 * so a screenshot sees it), at the bottom over the scrim; a tap on the scrim
 * closes it.
 */
@Composable
fun ChatMenuSheet(title: String, rows: List<ChatMenuRow>, onDismiss: () -> Unit, modifier: Modifier = Modifier) {
    var armed by remember { mutableStateOf<String?>(null) }
    // A row's own sheet in this one's place (Text size), by the row's label.
    var subOf by remember { mutableStateOf<String?>(null) }
    // Only while a row is armed: nothing waits once it is not.
    LaunchedEffect(armed) { if (armed != null) { delay(ARM_MS); armed = null } }
    val sub = subOf?.let { l -> rows.firstOrNull { it.label == l }?.sub?.invoke() }
    val shownTitle = sub?.first ?: title
    val shownRows = sub?.second ?: rows
    DsTheme {
        // Touches anywhere on it (its edge under the phone's buttons too) stay with it, never the scrim behind.
        Column(modifier.widthIn(max = SheetMaxW).fillMaxWidth().pointerInput(Unit) { detectTapGestures { } }) {
            DsSheetSurface(title = shownTitle) {
                for ((i, r) in shownRows.withIndex()) {
                    if (r.info) {
                        // A line of information, then a line parting it from the rows (the web's infos and sep).
                        DsSheetInfo(r.label)
                        if (i < shownRows.lastIndex) DsMenuSeparator()
                        continue
                    }
                    val on = r.armed != null && armed == r.label
                    DsSheetRow(
                        r.icon,
                        if (on) r.armed!! else r.label,
                        onClick = {
                            when {
                                r.sub != null -> subOf = r.label
                                r.stay -> r.onClick()
                                r.armed != null && !on -> armed = r.label
                                else -> { armed = null; onDismiss(); r.onClick() }
                            }
                        },
                        value = r.value,
                        mono = r.value != null,
                        danger = r.danger,
                        // Waiting for its second tap: the shared armed look (--bad on --bad-dim).
                        armed = on,
                    )
                }
            }
            // The sheet's colour carries on under the phone's own buttons.
            Box(Modifier.fillMaxWidth().background(DsColors.Bg2).windowInsetsBottomHeight(WindowInsets.navigationBars))
        }
    }
}

/** [ChatMenuSheet] over the chat: the scrim, and the sheet standing on the bottom edge. */
@Composable
fun ChatMenuOverlay(title: String, rows: List<ChatMenuRow>, onDismiss: () -> Unit) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.BottomCenter) {
        // The scrim beside the sheet, not round it: a screen reader gets it as one thing that closes the sheet.
        Box(
            Modifier
                .fillMaxSize()
                .background(DsColors.Scrim)
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onDismiss)
                .semantics { contentDescription = "Close"; role = Role.Button; onClick { onDismiss(); true } },
        )
        // Above the scrim; the sheet's surface keeps its touches.
        ChatMenuSheet(title, rows, onDismiss)
    }
}

/** How long a two-tap row waits for its second tap (as the workbench's close). */
private const val ARM_MS = 3000L

/** A tablet's sheet stands no wider than this, in the middle. */
private val SheetMaxW = 560.dp
