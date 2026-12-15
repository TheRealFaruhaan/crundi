package mv.obitech.crundi.ui.workbench

import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.ChatPlace
import mv.obitech.crundi.ui.components.ButtonKind
import mv.obitech.crundi.ui.components.CrundiButton
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsChip
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.dsFocusRing
import mv.obitech.crundi.ui.icons.CrundiIcon
import mv.obitech.crundi.ui.mini.MiniParked
import mv.obitech.crundi.ui.mini.miniActivity
import mv.obitech.crundi.ui.mini.miniTarget
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/** How a new terminal pane starts (the web's launch-terminal modes). */
enum class LaunchMode(val label: String) {
    Shell("Empty shell"),
    Chat("Claude UI mode"),
    ChatSkip("Claude UI mode, skip permissions"),
    Terminal("Terminal"),
    TerminalSkip("Terminal, skip permissions"),
}

/**
 * An empty slot (emptyLeafHtml, 3.12): a dashed --line-2 outline, radius 12,
 * the kinds that can be launched into it as small buttons, and the slot's own
 * Split right, Split down and Remove pane. [open]: kinds already in the
 * workbench, left out because they can be there only once.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EmptySlot(open: Set<PaneKind>, onLaunch: (PaneKind) -> Unit, onSplit: (Mosaic.Dir) -> Unit, onRemove: (() -> Unit)?, modifier: Modifier = Modifier) {
    DsTheme {
        Box(
            modifier.fillMaxSize().padding(3.dp).drawBehind {
                val w = DsDimens.Hairline.toPx()
                drawRoundRect(
                    DsColors.Line2,
                    topLeft = Offset(w / 2, w / 2),
                    size = Size(size.width - w, size.height - w),
                    style = Stroke(w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 3.dp.toPx()))),
                    cornerRadius = CornerRadius(DsDimens.RPanel.toPx()),
                )
            },
            contentAlignment = Alignment.Center,
        ) {
            // A short slot (a split) cut its buttons off: it scrolls, and is
            // centred whenever it all fits.
            BoxWithConstraints(Modifier.fillMaxSize()) {
                val tall = maxHeight
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterVertically),
                    modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min = tall).padding(DsDimens.S4),
                ) {
                    Text("Drop a panel here or launch a new one", style = DsType.Control.copy(color = DsColors.T3), textAlign = TextAlign.Center)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.widthIn(max = 300.dp),
                    ) {
                        for (k in PaneKind.addable) if (!(k.unique && k in open)) DsButton(k.label, { onLaunch(k) }, small = true, icon = k.icon)
                    }
                    // Wraps as whole buttons on a narrow pane.
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        DsButton("Split right", { onSplit(Mosaic.Dir.Row) }, variant = DsButtonVariant.Ghost, small = true, icon = "split-right")
                        DsButton("Split down", { onSplit(Mosaic.Dir.Col) }, variant = DsButtonVariant.Ghost, small = true, icon = "split-down")
                        if (onRemove != null) DsButton("Remove pane", onRemove, variant = DsButtonVariant.Ghost, small = true, icon = "x")
                    }
                }
            }
        }
    }
}

/**
 * A new terminal pane (the web's term-launch, 3.12 and Q24): Empty shell,
 * then Claude in UI mode or as a Terminal, each with its Skip Permissions
 * shield beside it, in the shared buttons' look: UI mode the primary, the
 * rest default buttons, the shields default buttons with the `shield` icon.
 * Nothing on it moves on its own (the UI mode hero's endless drift and caret
 * are gone). With a PC that can take chats ([places]), "Runs on" at the very
 * top picks where all three run (Empty shell, UI mode, Terminal): this
 * server, or that PC ([where] "worker:<id>"). The two Claude rows sit in a
 * card with "Claude" inside it (the web's term-agent-group, F282): a --line
 * hairline, radius 12, 16 by 20 inside, 8 between.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TerminalLauncher(
    onPick: (LaunchMode) -> Unit, busy: Boolean = false, error: String? = null,
    places: List<ChatPlace> = emptyList(), where: String = "", onWhere: (String) -> Unit = {},
    last: LaunchMode? = null,
) {
    DsTheme {
        Box(Modifier.fillMaxSize().padding(DsDimens.S4), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(DsDimens.S3), modifier = Modifier.widthIn(max = LaunchGroupW).fillMaxWidth()) {
                DsIcon("terminal", size = DsDimens.S5, tint = DsColors.T3)
                if (places.isNotEmpty()) {
                    // For all three, as the web's tl-where.
                    val picked = where.takeIf { w -> places.any { it.where == w } }.orEmpty()
                    val names = listOf("This server") + places.map { it.title }
                    val at = if (picked.isEmpty()) 0 else 1 + places.indexOfFirst { it.where == picked }
                    val pick: (Int) -> Unit = { i -> onWhere(if (i == 0) "" else places[i - 1].where) }
                    Column(Modifier.widthIn(max = LaunchRowW).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Runs on", style = DsType.Meta.copy(color = DsColors.T2))
                        // A segmented control holds up to four; more PCs than that are chips that wrap.
                        if (names.size <= 4) DsSegmented(names, at, pick, enabled = !busy)
                        else FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            names.forEachIndexed { i, n -> DsChip(n, i == at, { pick(i) }, enabled = !busy) }
                        }
                        places.firstOrNull { it.where == picked && picked.isNotEmpty() }?.let { pc ->
                            Text("Runs on ${pc.title}: its own Claude, the project cloned there; changes come back to a branch here", style = DsType.Desc)
                        }
                    }
                }
                // At its own width, at least 190, centred above the card (the web's .term-launch .ds-btn min-width, F297).
                DsButton("Empty shell", { onPick(LaunchMode.Shell) }, Modifier.widthIn(min = LaunchButtonMinW), enabled = !busy)
                Column(
                    Modifier
                        .padding(top = DsDimens.S1)
                        .fillMaxWidth()
                        .border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard)
                        .padding(horizontal = DsDimens.S5, vertical = DsDimens.S4),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
                ) {
                    Text("Claude", style = DsType.Meta.copy(color = DsColors.T3))
                    Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), modifier = Modifier.fillMaxWidth()) {
                        DsButton("UI mode", { onPick(LaunchMode.Chat) }, Modifier.weight(1f).height(DsDimens.HField).lastUsed(last == LaunchMode.Chat, primary = true), variant = DsButtonVariant.Primary, icon = "message-square", enabled = !busy)
                        SkipButton("UI mode, skip permissions", !busy, last == LaunchMode.ChatSkip) { onPick(LaunchMode.ChatSkip) }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), modifier = Modifier.fillMaxWidth()) {
                        DsButton("Terminal", { onPick(LaunchMode.Terminal) }, Modifier.weight(1f).height(DsDimens.HField).lastUsed(last == LaunchMode.Terminal), icon = "terminal", enabled = !busy)
                        SkipButton("Terminal, skip permissions", !busy, last == LaunchMode.TerminalSkip) { onPick(LaunchMode.TerminalSkip) }
                    }
                }
                if (error != null) Text(error, style = DsType.Desc.copy(color = DsColors.Bad), textAlign = TextAlign.Center)
            }
        }
    }
}

/** The launcher's rows (the web's .tl-row, 300) and the Claude card round them (300 and 20 a side). */
private val LaunchRowW = 300.dp
/** The Empty shell button's least width (the web's .term-launch .ds-btn min-width 190). */
private val LaunchButtonMinW = 190.dp
private val LaunchGroupW = 340.dp

/** The last-used dot's size (the web's .tl-last::after, 6). */
private val LastDot = 6.dp
/** What the last-used button gains for a screen reader (the web's title). */
const val LAST_USED = "Last used for this project"

/**
 * The mode this project launched last (the web's .tl-last): a 6 dot, 4 in from the button's top right corner, in
 * --t2, or --bg0 on the primary button; a screen reader hears [LAST_USED]. Drawn once, it never moves.
 */
private fun Modifier.lastUsed(on: Boolean, primary: Boolean = false): Modifier = if (!on) this else this
    .semantics { stateDescription = LAST_USED }
    .drawWithContent {
        drawContent()
        val r = LastDot.toPx() / 2
        val inset = DsDimens.S1.toPx()
        drawCircle(if (primary) DsColors.Bg0 else DsColors.T2, r, Offset(size.width - inset - r, inset + r))
    }

/**
 * A Skip Permissions half: a default button holding only the `shield`, as
 * tall as its row (40) and 44 wide; [label] says what it starts. Pressed it
 * takes the --bg3 fill, as the shared buttons do on a finger.
 */
@Composable
private fun SkipButton(label: String, enabled: Boolean, last: Boolean, onClick: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    Box(
        Modifier
            .dsFocusRing(focused && enabled, DsDimens.ShapeCtl)
            .size(DsDimens.Touch, DsDimens.HField)
            .background(if (pressed && enabled) DsColors.Pressed else DsColors.Bg2, DsDimens.ShapeCtl)
            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl)
            .clickable(interactionSource = src, indication = null, enabled = enabled, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label }
            .lastUsed(last),
        contentAlignment = Alignment.Center,
    ) {
        DsIcon("shield", size = DsDimens.BtnIcon, tint = if (enabled) DsColors.T1 else DsColors.T3)
    }
}

/**
 * A parked pane (closed when Crundi restarted, or put away): a blurred copy
 * of what it showed, and Resume over it (.parked-cell .pk-veil). [preview] is
 * the copy; until a kind supplies one, a still outline of lines stands in.
 */
@Composable
fun ParkedBody(v: PaneView, onResume: (mode: String) -> Unit, busy: Boolean = false, busyMode: String = "resume", preview: @Composable (peek: Boolean) -> Unit = { GhostLines() }) {
    val p = v.pane
    val isChat = v.parkedAs == PaneKind.Chat
    // Peek: the conversation read as it is, without resuming it (a chat with one to read).
    var peek by rememberSaveable(v.key) { mutableStateOf(false) }
    if (peek && isChat && p != null && p.hasSession) {
        Box(Modifier.fillMaxSize()) {
            preview(true)
            // Back to the parked view, floating over the conversation.
            CrundiButton("Parked view", { peek = false }, Modifier.align(Alignment.TopEnd).padding(10.dp), icon = "eye-off")
            // A reply resumes the chat, as anything done here does.
            Row(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(10.dp).clip(RoundedCornerShape(20.dp))
                    .background(CrundiColors.BgSecondary).border(1.dp, CrundiColors.Border, RoundedCornerShape(20.dp))
                    .clickable(enabled = !busy) { onResume("resume") }.padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(if (busy) "Resuming…" else "Reply to resume the chat", style = CrundiType.Body.copy(color = CrundiColors.TextMuted), modifier = Modifier.weight(1f))
                CrundiIcon("send", size = 16.dp, tint = CrundiColors.TextMuted)
            }
        }
        return
    }
    // The web's parkedChoicesHtml: whenever there is a conversation to leave
    // behind, "New session" (the pane and its place, a fresh conversation);
    // for a long chat, the token warning and "Compact and resume". A plain
    // shell has nothing to resume, so Resume already starts it fresh.
    val choices = p != null && !p.shellOnly && p.hasSession
    val heavy = choices && p!!.heavy
    // Mini (ui.mini) may come and stand on Resume, or fret over a long conversation.
    val miniId = p?.id
    MiniParked(miniId, ready = !busy, long = isChat && heavy)
    Box(Modifier.fillMaxSize().miniTarget(miniId, "pk-veil").miniActivity(miniId)) {
        Box(Modifier.fillMaxSize().then(if (Build.VERSION.SDK_INT >= 31) Modifier.blur(6.dp) else Modifier)) { preview(false) }
        Box(Modifier.fillMaxSize().background(CrundiColors.BgPrimary.copy(alpha = 0.72f)), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.widthIn(max = 280.dp).padding(16.dp)) {
                Text(
                    if (v.pane?.reason == "restart") "Closed when Crundi restarted" else "Put away to resume later",
                    style = CrundiType.Heading, textAlign = TextAlign.Center,
                )
                Text(
                    if (v.parkedAs == PaneKind.Chat) "The conversation is kept. Resume starts its Claude again where it left off." else "Resume opens the terminal again.",
                    style = CrundiType.Small, textAlign = TextAlign.Center,
                )
                if (heavy) Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    CrundiIcon("shield-alert", size = 14.dp, tint = CrundiColors.Yellow)
                    Text("%.1fk tokens, a long conversation".format(p!!.tokens / 1000.0), style = CrundiType.Small.copy(color = CrundiColors.Yellow))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    CrundiButton(if (busy && busyMode == "resume") "Resuming…" else "Resume", { onResume("resume") }, Modifier.miniTarget(miniId, "pk-resume"), kind = ButtonKind.Primary, icon = "play", enabled = !busy)
                    // Right of Resume (the owner's sketch): read it without resuming.
                    if (isChat && p != null && p.hasSession) CrundiButton("Peek", { peek = true }, icon = "eye", enabled = !busy)
                }
                if (isChat && heavy) CrundiButton(if (busy && busyMode == "compact") "Compacting…" else "Compact and resume", { onResume("compact") }, Modifier.miniTarget(miniId, "pk-compact"), enabled = !busy)
                if (choices) CrundiButton(if (busy && busyMode == "new") "Starting…" else "New session", { onResume("new") }, kind = ButtonKind.Ghost, icon = "plus", enabled = !busy)
                if (choices) Text("New session starts a fresh conversation here. The old one is kept and can be resumed from the session list.", style = CrundiType.Meta.copy(color = CrundiColors.TextMuted), textAlign = TextAlign.Center)
            }
        }
    }
}

/** Grey lines where text was: what a parked pane shows when there is no copy of it. */
@Composable
fun GhostLines() {
    Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        for (w in listOf(0.9f, 0.7f, 0.85f, 0.5f, 0.95f, 0.6f, 0.8f, 0.4f, 0.75f, 0.9f)) {
            Box(Modifier.fillMaxWidth(w).height(10.dp).clip(RoundedCornerShape(5.dp)).background(CrundiColors.BgTertiary))
        }
    }
}
