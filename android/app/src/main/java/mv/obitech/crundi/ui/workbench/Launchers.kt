package mv.obitech.crundi.ui.workbench

import androidx.compose.foundation.border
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.LaunchedEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.model.ChatPlace
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsChip
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/**
 * How a new terminal pane starts (the web's launch-terminal modes). The
 * launcher offers Empty shell, Chat and Terminal (build spec 3, 3.12): every
 * chat and Claude terminal starts in the default mode for new chats, with
 * Bypass checks a switch away. The two skip modes are only ever a mode
 * remembered from before, and read as Chat and Terminal.
 */
enum class LaunchMode(val label: String) {
    Shell("Empty shell"),
    Chat("Chat"),
    ChatSkip("Chat, skip permissions"),
    Terminal("Terminal"),
    TerminalSkip("Terminal, skip permissions"),
}

/** "Starts in Manual" under the launcher's Chat and Terminal: the stored default ([mode] "" for none, null not known). */
fun launchStartsIn(mode: String?): String? = when {
    mode == null -> null
    mode.isEmpty() -> "Starts with Claude Code's own setting"
    else -> "Starts in " + mv.obitech.crundi.ui.chats.permMode(mode).name
}

/**
 * The default mode for new chats, for the launcher's line: "" for Claude
 * Code's own setting (also on a server without "chat-defaults", which starts
 * every chat that way), null while not known (loading, or a collaborator,
 * whose chats start as the owner set).
 */
@Composable
fun rememberLaunchDefault(): String? {
    val services = LocalAppServices.current
    val shell by services.shell.state.collectAsStateWithLifecycle()
    val ok = ChatsApi.Caps.DEFAULTS in shell.capabilities
    var mode by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(ok) { mode = if (ok) runCatching { services.api.chats.defaults().permissionMode }.getOrNull() else "" }
    return mode
}

/**
 * An empty slot (emptyLeafHtml, 3.12): a dashed --line-2 outline, radius 12,
 * the kinds that can be launched into it as small buttons, and the slot's own
 * Split right, Split down and Remove pane. [open]: kinds already in the
 * workbench, left out because they can be there only once.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EmptySlot(open: Set<PaneKind>, onLaunch: (PaneKind) -> Unit, onSplit: (Mosaic.Dir) -> Unit, onRemove: (() -> Unit)?, modifier: Modifier = Modifier, collaborator: Boolean = false) {
    DsTheme {
        Box(
            modifier.fillMaxSize().padding(DashInset).drawBehind {
                val w = DsDimens.Hairline.toPx()
                drawRoundRect(
                    DsColors.Line2,
                    topLeft = Offset(w / 2, w / 2),
                    size = Size(size.width - w, size.height - w),
                    style = Stroke(w, pathEffect = PathEffect.dashPathEffect(floatArrayOf(DsDimens.S1.toPx(), DashInset.toPx()))),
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
                    verticalArrangement = Arrangement.spacedBy(DsDimens.S25, Alignment.CenterVertically),
                    modifier = Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min = tall).padding(DsDimens.S4),
                ) {
                    Text("Drop a panel here or launch a new one", style = DsType.Control.copy(color = DsColors.T3), textAlign = TextAlign.Center)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(DsDimens.S15, Alignment.CenterHorizontally),
                        verticalArrangement = Arrangement.spacedBy(DsDimens.S15),
                        modifier = Modifier.widthIn(max = ChoiceMaxW),
                    ) {
                        for (k in PaneKind.addable(collaborator)) if (!(k.unique && k in open)) DsButton(k.label, { onLaunch(k) }, small = true, icon = k.icon)
                    }
                    // Wraps as whole buttons on a narrow pane.
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(DsDimens.S15, Alignment.CenterHorizontally),
                        verticalArrangement = Arrangement.spacedBy(DsDimens.S15),
                    ) {
                        DsButton("Split right", { onSplit(Mosaic.Dir.Row) }, variant = DsButtonVariant.Ghost, small = true, icon = "split-right")
                        DsButton("Split down", { onSplit(Mosaic.Dir.Col) }, variant = DsButtonVariant.Ghost, small = true, icon = "split-down")
                        if (onRemove != null) DsButton(REMOVE_PANE, onRemove, variant = DsButtonVariant.Ghost, small = true, icon = "x")
                    }
                }
            }
        }
    }
}

/**
 * A new terminal pane (the web's term-launch, 3.12 of phase 2 and of build
 * spec 3): Empty shell, then Claude as a Chat (the primary) or a Terminal,
 * in the shared buttons' look, and under them which mode they start in
 * ([startsIn], the default for new chats). Nothing on it moves on its own.
 * With a PC that can take chats ([places]), "Runs on" at the very top picks
 * where all three run: this server, or that PC ([where] "worker:<id>"). The
 * two Claude buttons sit in a card with "Claude" inside it (the web's
 * term-agent-group): a --line hairline, radius 12, 16 by 20 inside, 8
 * between. [last] marks the mode this project launched last (a skip mode
 * remembered from before marks its plain twin).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TerminalLauncher(
    onPick: (LaunchMode) -> Unit, busy: Boolean = false, error: String? = null,
    places: List<ChatPlace> = emptyList(), where: String = "", onWhere: (String) -> Unit = {},
    last: LaunchMode? = null,
    startsIn: String? = rememberLaunchDefault(),
    /** A collaborator's only way in is Chat: the server refuses them a shell and a terminal (the web's body.is-collab). */
    collaborator: Boolean = false,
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
                    Column(Modifier.widthIn(max = LaunchRowW).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S15)) {
                        Text("Runs on", style = DsType.Meta.copy(color = DsColors.T2))
                        // A segmented control holds up to four; more PCs than that are chips that wrap.
                        if (names.size <= 4) DsSegmented(names, at, pick, enabled = !busy)
                        else FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S15), verticalArrangement = Arrangement.spacedBy(DsDimens.S15)) {
                            names.forEachIndexed { i, n -> DsChip(n, i == at, { pick(i) }, enabled = !busy) }
                        }
                        places.firstOrNull { it.where == picked && picked.isNotEmpty() }?.let { pc ->
                            Text("Runs on ${pc.title}: its own Claude, the project cloned there; changes come back to a branch here", style = DsType.Desc)
                        }
                    }
                }
                // At its own width, at least 190, centred above the card (the web's .term-launch .ds-btn min-width, F297).
                if (!collaborator) DsButton("Empty shell", { onPick(LaunchMode.Shell) }, Modifier.widthIn(min = LaunchButtonMinW), enabled = !busy)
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
                        DsButton("Chat", { onPick(LaunchMode.Chat) }, Modifier.weight(1f).height(DsDimens.HField).lastUsed(last == LaunchMode.Chat || last == LaunchMode.ChatSkip, primary = true), variant = DsButtonVariant.Primary, icon = "message-square", enabled = !busy)
                        if (!collaborator) DsButton("Terminal", { onPick(LaunchMode.Terminal) }, Modifier.weight(1f).height(DsDimens.HField).lastUsed(last == LaunchMode.Terminal || last == LaunchMode.TerminalSkip), icon = "terminal", enabled = !busy)
                    }
                    launchStartsIn(startsIn)?.let { Text(it, style = DsType.Meta, textAlign = TextAlign.Center) }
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

// ─── Its own sizes ───

private val DashInset = 3.dp
private val ChoiceMaxW = 300.dp
