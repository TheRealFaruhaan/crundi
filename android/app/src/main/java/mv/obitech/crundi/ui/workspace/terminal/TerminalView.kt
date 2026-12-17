package mv.obitech.crundi.ui.workspace.terminal

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.LineHeightStyle
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsHoldRing
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.dsRingPick
import mv.obitech.crundi.ui.theme.CrundiColors
import mv.obitech.crundi.ui.theme.CrundiType
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme

/**
 * The desktop's xterm theme (TERM_THEME in src/webapp-html.js), one for one.
 * Only terminals use these: everything else draws with CrundiColors. The
 * background is the web's TERM_BG, the system's --bg0 (Issue 9).
 */
object TermPalette {
    val Background = DsColors.Bg0
    val Foreground = CrundiColors.TextPrimary
    val Cursor = CrundiColors.Accent
    val Selection = Color(0x4D6366F1)

    /** black, red, green, yellow, blue, magenta, cyan, white; then the bright ones. */
    val ansi = listOf(
        Color(0xFF1A1A28), Color(0xFFEF4444), Color(0xFF10B981), Color(0xFFF59E0B),
        Color(0xFF6366F1), Color(0xFFA855F7), Color(0xFF06B6D4), Color(0xFFE8E8F0),
        Color(0xFF5A5A78), Color(0xFFF87171), Color(0xFF34D399), Color(0xFFFBBF24),
        Color(0xFF818CF8), Color(0xFFC084FC), Color(0xFF22D3EE), Color(0xFFFFFFFF),
    )

    private val cube = intArrayOf(0, 95, 135, 175, 215, 255)

    /** A packed colour from [TermEmulator] (0 is the default, given as [default]). */
    fun color(packed: Long, default: Color): Color = when {
        packed == 0L -> default
        packed and TermEmulator.RGB != 0L -> Color(0xFF000000.toInt() or (packed and 0xFFFFFF).toInt())
        else -> index((packed - 1).toInt())
    }

    fun index(i: Int): Color = when {
        i < 16 -> ansi[i]
        i < 232 -> { val n = i - 16; Color(cube[n / 36], cube[(n / 6) % 6], cube[n % 6]) }
        else -> { val v = 8 + (i - 232) * 10; Color(v, v, v) }
    }
}

/** One terminal row as styled text: colours, bold, italic, underline, inverse, and the cursor. */
fun termLine(line: TermEmulator.Line, cursorX: Int = -1): AnnotatedString = buildAnnotatedString {
    val n = line.chars.size
    var lastNonBlank = -1
    for (x in 0 until n) if (line.chars[x] != 0 || TermEmulator.bg(line.styles[x]) != 0L || x == cursorX) lastNonBlank = x
    var x = 0
    while (x <= lastNonBlank) {
        val s = line.styles[x]
        var e = x + 1
        while (e <= lastNonBlank && line.styles[e] == s && e != cursorX && x != cursorX) e++
        val run = StringBuilder()
        for (i in x until e) { val c = line.chars[i]; if (c != TermEmulator.WIDE_TAIL) run.appendCodePoint(if (c == 0) ' '.code else c) }
        withStyle(spanOf(s, x == cursorX)) { append(run.toString()) }
        x = e
    }
}

private fun spanOf(style: Long, cursor: Boolean): SpanStyle {
    val f = TermEmulator.flags(style)
    var fgPacked = TermEmulator.fg(style)
    // Bold with one of the first 8 colours shows its bright twin, as xterm does.
    if (f and TermEmulator.BOLD != 0L && fgPacked in 1L..8L) fgPacked += 8
    var fg = TermPalette.color(fgPacked, TermPalette.Foreground)
    var bg = TermPalette.color(TermEmulator.bg(style), Color.Transparent)
    if (f and TermEmulator.INVERSE != 0L) { val t = fg; fg = if (bg == Color.Transparent) TermPalette.Background else bg; bg = t }
    if (cursor) { bg = TermPalette.Cursor; fg = TermPalette.Background }
    if (f and TermEmulator.DIM != 0L) fg = fg.copy(alpha = 0.6f)
    if (f and TermEmulator.HIDDEN != 0L) fg = Color.Transparent
    return SpanStyle(
        color = fg,
        background = bg,
        fontWeight = if (f and TermEmulator.BOLD != 0L) FontWeight.Bold else null,
        fontStyle = if (f and TermEmulator.ITALIC != 0L) FontStyle.Italic else null,
        textDecoration = when {
            f and TermEmulator.UNDERLINE != 0L && f and TermEmulator.STRIKE != 0L -> TextDecoration.combine(listOf(TextDecoration.Underline, TextDecoration.LineThrough))
            f and TermEmulator.UNDERLINE != 0L -> TextDecoration.Underline
            f and TermEmulator.STRIKE != 0L -> TextDecoration.LineThrough
            else -> null
        },
    )
}

/** The text style of terminal cells at [fontSize] sp: the desktop's mono, rows a fixed height. */
fun termTextStyle(fontSize: Int): TextStyle = CrundiType.Code.copy(
    fontSize = fontSize.sp,
    lineHeight = (fontSize * 1.25f).sp,
    color = TermPalette.Foreground,
    lineHeightStyle = LineHeightStyle(LineHeightStyle.Alignment.Center, LineHeightStyle.Trim.None),
)

/**
 * The terminal's screen and scrollback, drawn from [emu]. [version] is the
 * emulator's [TermEmulator.version] read as state, so new output redraws.
 * Measures how many cells fit and calls [onSize] (cols, rows) whenever that
 * changes, so the program on the server can lay itself out to the phone.
 * Follows the output while the view is at the bottom; scrolling up stops
 * that until the person scrolls back down (or taps Scroll to bottom).
 *
 * As on the mobile web: a vertical swipe scrolls the scrollback; a long
 * press opens the hold ring (DsHoldRing; releasing over a slot sends its key
 * through [onKey] as bytes, releasing in the middle sends nothing); "Select"
 * swaps in plain selectable text so a drag selects instead of scrolling,
 * "Done" swaps back. [ringAt] and [ringOn] draw the ring held (pictures).
 */
@Composable
fun TerminalView(
    emu: TermEmulator,
    version: Long,
    fontSize: Int,
    modifier: Modifier = Modifier,
    onSize: (cols: Int, rows: Int) -> Unit = { _, _ -> },
    onKey: ((String) -> Unit)? = null,
    selecting: Boolean = false,
    onSelect: (() -> Unit)? = null,
    ringAt: Offset? = null,
    ringOn: Int? = null,
    /** Follow new output to the bottom (false only for pictures of a scrolled-up view). */
    follow: Boolean = true,
) {
    val style = remember(fontSize) { termTextStyle(fontSize) }
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val cell = remember(fontSize, density) { measurer.measure("MMMMMMMMMM", style).size.width / 10f }
    val rowH = with(density) { style.lineHeight.toDp() }
    val scope = rememberCoroutineScope()
    val send by rememberUpdatedState(onKey)
    BoxWithConstraints(modifier.background(TermPalette.Background)) {
        val box = this
        val cols = with(density) { ((maxWidth - 12.dp).toPx() / cell).toInt() }.coerceIn(20, 300)
        val rows = ((maxHeight - 8.dp) / rowH).toInt().coerceIn(4, 200)
        LaunchedEffect(cols, rows) { onSize(cols, rows) }
        val list = rememberLazyListState()
        val atBottom by remember { derivedStateOf { val info = list.layoutInfo; info.visibleItemsInfo.lastOrNull()?.index?.let { it >= info.totalItemsCount - 2 } ?: true } }
        val count = emu.lineCount
        LaunchedEffect(version, count) { if (follow && atBottom && count > 0) list.scrollToItem(count - 1) }
        // The ring while it is held: composed only then, so nothing of it is drawn at rest.
        var ring by remember { mutableStateOf(ringAt?.let { RingHold(it, ringOn) }) }
        val outPx = with(density) { DsDimens.RingOut.toPx() }
        // The ring keeps its outer slots inside the view: a slot's half and 2 more from every edge, as today.
        val edgePx = with(density) { (DsDimens.RingOut + DsDimens.RingSlot / 2 + DsDimens.S05).toPx() }
        val wPx = with(density) { box.maxWidth.toPx() }
        val hPx = with(density) { box.maxHeight.toPx() }
        fun clamp(o: Offset) = Offset(o.x.coerceIn(edgePx, maxOf(edgePx, wPx - edgePx)), o.y.coerceIn(edgePx, maxOf(edgePx, hPx - edgePx)))
        if (selecting) {
            // Plain text of the whole buffer, selectable; no gestures of ours on top.
            val plain = remember(version, count) { buildString { for (i in 0 until count) { if (i > 0) append('\n'); append(emu.line(i).text()) } } }
            val sel = rememberScrollState()
            LaunchedEffect(Unit) { sel.scrollTo(sel.maxValue) }
            SelectionContainer(Modifier.fillMaxSize().verticalScroll(sel).padding(horizontal = 6.dp, vertical = 4.dp)) {
                Text(plain, style = style.copy(lineHeightStyle = null), softWrap = false)
            }
        } else {
            LazyColumn(
                state = list,
                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 4.dp),
                modifier = Modifier.fillMaxSize().then(
                    if (onKey == null) Modifier else Modifier.pointerInput(emu, wPx, hPx) {
                        longPressRing(
                            onOpen = { ring = RingHold(clamp(it), null) },
                            onMove = { p -> ring = ring?.let { r -> r.copy(active = dsRingPick(r.center, p, outPx)) } },
                            onEnd = { go ->
                                val a = ring?.active
                                ring = null
                                if (go && a != null) send?.invoke(termRingBytes(a, emu.appCursorKeys))
                            },
                        )
                    },
                ),
            ) {
                items(count) { i ->
                    val cursorAt = if (emu.cursorVisible && i == emu.scrollbackSize + emu.cursorY) emu.cursorX else -1
                    val text = remember(version, i, count) { termLine(emu.line(i), cursorAt) }
                    Text(text, style = style, softWrap = false, maxLines = 1, modifier = Modifier.fillMaxWidth().height(rowH))
                }
            }
        }
        // Select (a small button; the primary look and "Done" while selecting) and Scroll to bottom, over the output.
        if (onSelect != null) DsTheme {
            DsButton(
                if (selecting) "Done" else "Select", onSelect,
                Modifier.align(Alignment.TopEnd).padding(DsDimens.S2),
                variant = if (selecting) DsButtonVariant.Primary else DsButtonVariant.Default,
                small = true,
            )
        }
        if (!selecting && !atBottom && count > 0) DsTheme {
            DsIconButton(
                "arrow-down", "Scroll to bottom", { scope.launch { list.scrollToItem(count - 1) } },
                Modifier.align(Alignment.BottomCenter).padding(bottom = DsDimens.S4)
                    .background(DsColors.Bg2, DsDimens.ShapeCtl)
                    .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCtl),
            )
        }
        ring?.let { r -> DsHoldRing(r.center, r.active) }
    }
}

// ─── The hold ring (long-press a terminal) ───

/** The ring while it is held: its middle (px, in the view) and the slot under the finger (an index of DsRingSlots), if any. */
data class RingHold(val center: Offset, val active: Int?)

/**
 * A long press (380 ms, the finger still within 12 dp) opens the ring; the
 * finger then picks a slot and releasing sends it (releasing in the middle
 * picks none). Anything else (a swipe, a tap, a second finger) is left
 * alone, so the list scrolls as usual.
 */
private suspend fun PointerInputScope.longPressRing(onOpen: (Offset) -> Unit, onMove: (Offset) -> Unit, onEnd: (send: Boolean) -> Unit) {
    val slop = HOLD_SLOP.toPx()
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        val start = down.position
        val gaveUp = withTimeoutOrNull(HOLD_MS) {
            while (true) {
                val ev = awaitPointerEvent(PointerEventPass.Initial)
                val c = ev.changes.firstOrNull { it.id == down.id }
                if (c == null || !c.pressed || ev.changes.size > 1 || c.isConsumed || (c.position - start).getDistance() > slop) return@withTimeoutOrNull true
            }
            @Suppress("UNREACHABLE_CODE") true
        }
        if (gaveUp != null) return@awaitEachGesture
        onOpen(start)
        while (true) {
            val ev = awaitPointerEvent(PointerEventPass.Initial)
            val c = ev.changes.firstOrNull { it.id == down.id }
            if (c == null) { onEnd(false); return@awaitEachGesture }
            c.consume()
            if (!c.pressed) { onEnd(true); return@awaitEachGesture }
            onMove(c.position)
        }
    }
}

/** How long a finger holds still before the ring opens, and how far it may wander meanwhile (today's numbers). */
const val HOLD_MS = 380L
private val HOLD_SLOP = 12.dp

/** The keys a phone keyboard lacks, as the desktop's key panel sends them. */
object TermKeys {
    const val ESC = "\u001b"
    const val TAB = "\t"
    const val SHIFT_TAB = "\u001b[Z"
    const val ENTER = "\r"
    const val CTRL_C = "\u0003"
    fun arrow(dir: Char, app: Boolean) = (if (app) "\u001bO" else "\u001b[") + dir
    /** Ctrl with a key: letters and @[\]^_ to their control codes; anything else as it is. */
    fun ctrl(c: Char): String {
        val u = c.uppercaseChar()
        return when {
            u in 'A'..'Z' -> (u.code - 64).toChar().toString()
            u in "@[\\]^_" -> (u.code - 64).toChar().toString()
            c == ' ' || c == '2' -> "\u0000"
            c == '?' -> "\u007f"
            else -> c.toString()
        }
    }
}

