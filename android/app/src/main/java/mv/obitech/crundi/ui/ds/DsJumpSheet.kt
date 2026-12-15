package mv.obitech.crundi.ui.ds

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.flow.first
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsTouchArea
import mv.obitech.crundi.ui.theme.DsType

/**
 * One place the jump list can go: a panel, a chat, a card, a project or a tab.
 * `meta` is the --t3 text at its right (the project, the kind, a card's
 * column); `match` is what the query is matched against (the title, and for a
 * chat its project too).
 */
@Immutable
data class DsJumpItem(
    val key: String,
    val icon: String,
    val title: String,
    val meta: String = "",
    val match: String = "$title $meta",
    /** A project's own picture (its icon's URL, or null) drawn at 16 in place of [icon], with [letters] until it loads. */
    val picture: String? = null,
    /** A project's letters (dsProjectLetters): set, the item draws the project's picture, not [icon]. */
    val letters: String? = null,
)

/** A group of the list: "Panels", "Chats", "Cards", "Projects", "Tabs" (or, for an empty query, "Recent"). */
@Immutable
data class DsJumpGroup(val name: String, val items: List<DsJumpItem>)

/** One line of the shown list: a group's heading, an item, or "Show N more" under a group cut at 8. */
sealed interface DsJumpRow {
    data class Head(val group: String) : DsJumpRow
    data class Item(val item: DsJumpItem) : DsJumpRow
    data class More(val group: String, val count: Int) : DsJumpRow
}

/**
 * The list for `query` (the build spec's 3.9): each group only when it has
 * matches, in the order given, at most `per` items each unless the group is
 * in `expanded` ("Show 12 more" opens it). A match is case-insensitive and
 * needs every word of the query in the item's `match`. An empty query shows
 * the groups as given (the caller gives the last five places and the open
 * panels).
 */
fun dsJumpRows(groups: List<DsJumpGroup>, query: String, expanded: Set<String> = emptySet(), per: Int = DsDimens.JumpPerGroup): List<DsJumpRow> {
    val words = query.trim().lowercase().split(Regex("\\s+")).filter { it.isNotEmpty() }
    val rows = ArrayList<DsJumpRow>()
    for (g in groups) {
        val hits = if (words.isEmpty()) g.items else g.items.filter { it.match.lowercase().let { m -> words.all { w -> m.contains(w) } } }
        if (hits.isEmpty()) continue
        rows += DsJumpRow.Head(g.name)
        val shown = if (g.name in expanded) hits else hits.take(per)
        shown.forEach { rows += DsJumpRow.Item(it) }
        if (shown.size < hits.size) rows += DsJumpRow.More(g.name, hits.size - shown.size)
    }
    return rows
}

/** "Nothing matches “foo”", with typographic quotes as the web writes it. */
fun dsJumpEmpty(query: String): String = "Nothing matches \u201C${query.trim()}\u201D"

/**
 * The jump list (the web's ds-jump), opened by Ctrl K on a hardware
 * keyboard and More › Jump to…. On the phone the whole screen on --bg2, square
 * at the top, inside the system bars, rising as a sheet: Back (arrow-left 18 in
 * a 40 square) and the field at its top, the list taking the rest; the system
 * Back closes it too. On a tablet a dialog 560 wide (at most the window less 16
 * a side), 12 under the top bar, on --bg2 with --line-2, radius 12, the list at
 * most 60% of the window high, then scrolling.
 *
 * The field ("Jump to a panel, card or chat", with `search` and an "Esc"
 * keycap) filters as you type; Up and Down move the highlight, Enter goes
 * there, Esc closes. `onGo` gets the item; the screen does the going (focus a
 * panel, goToChat, open the card, select the project, switch the tab).
 */
@Composable
fun DsJumpSheet(
    groups: List<DsJumpGroup>,
    onGo: (DsJumpItem) -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    phone: Boolean = dsPhone(),
    initialQuery: String = "",
    /** What an empty query shows (the web's `empty`): the last places gone to and the open panels. Null: [groups]. */
    empty: List<DsJumpGroup>? = null,
) {
    if (phone) {
        // The whole screen, square at the top, inside the system bars; it rises as a sheet does (at once when motion is still).
        Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
            DsTouchArea {
                val still = motionStill()
                val rise = remember { Animatable(if (still) 0f else 1f) }
                LaunchedEffect(Unit) { if (!still) rise.animateTo(0f, tween(DsMotion.Enter, easing = DsMotion.Ease)) }
                Box(
                    modifier
                        .fillMaxSize()
                        .graphicsLayer { translationY = rise.value * size.height }
                        .background(DsColors.Bg2)
                        .windowInsetsPadding(WindowInsets.systemBars.union(WindowInsets.ime))
                        .padding(DsDimens.JumpPad),
                ) {
                    DsJumpList(groups, onGo, onDismiss, Modifier.fillMaxSize(), phone = true, initialQuery = initialQuery, empty = empty)
                }
            }
        }
    } else {
        Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            DsTouchArea {
                val noRipple = remember { MutableInteractionSource() }
                BoxWithConstraints(Modifier.fillMaxSize().clickable(noRipple, indication = null, onClick = onDismiss), contentAlignment = Alignment.TopCenter) {
                    val listMax = maxHeight * DsDimens.JumpListMaxShare
                    Box(
                        modifier
                            .padding(top = DsDimens.TopBar + DsDimens.JumpTop, start = DsDimens.JumpMargin, end = DsDimens.JumpMargin)
                            .widthIn(max = DsDimens.JumpW)
                            .fillMaxWidth()
                            .dsFloatShadow(DsDimens.RMenu)
                            .background(DsColors.Bg2, DsDimens.ShapeJump)
                            .border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeJump)
                            // A press inside does not close it.
                            .clickable(noRipple, indication = null) {}
                            .padding(DsDimens.Hairline + DsDimens.JumpPad),
                    ) {
                        DsJumpList(groups, onGo, onDismiss, Modifier.heightIn(max = listMax + DsDimens.HField * 2), phone = false, initialQuery = initialQuery, empty = empty)
                    }
                }
            }
        }
    }
}

/**
 * The jump list's field and list, without the sheet or dialog round them
 * (DsJumpSheet floats it; on its own it is for pictures). It takes focus when it
 * opens, so typing filters at once.
 */
@Composable
fun DsJumpList(groups: List<DsJumpGroup>, onGo: (DsJumpItem) -> Unit, onDismiss: () -> Unit, modifier: Modifier = Modifier, phone: Boolean = dsPhone(), initialQuery: String = "", empty: List<DsJumpGroup>? = null) {
    var query by rememberSaveable { mutableStateOf(initialQuery) }
    var expanded by remember { mutableStateOf(emptySet<String>()) }
    val rows = remember(groups, empty, query, expanded) { dsJumpRows(if (query.isBlank() && empty != null) empty else groups, query, expanded) }
    val picks = remember(rows) { rows.indices.filter { rows[it] !is DsJumpRow.Head } }
    var at by remember(rows) { mutableIntStateOf(0) }
    val list = rememberLazyListState()
    val focus = remember { FocusRequester() }
    val inspect = LocalInspectionMode.current
    LaunchedEffect(Unit) { if (!inspect) runCatching { focus.requestFocus() } }
    // Keep the highlighted item in view, moving the list as little as it can (the web's scrollIntoView "nearest").
    // The first time, the rows are not laid out yet: wait for that once (no frame is asked for), then look. The first
    // item of all brings its group's heading with it.
    LaunchedEffect(at, picks) {
        val i = picks.getOrNull(at) ?: return@LaunchedEffect
        val info = snapshotFlow { list.layoutInfo }.first { it.visibleItemsInfo.isNotEmpty() }
        val seen = info.visibleItemsInfo.firstOrNull { it.index == i }
        when {
            seen == null -> list.scrollToItem(if (at == 0) 0 else i)
            seen.offset < info.viewportStartOffset -> if (at == 0) list.scrollToItem(0) else list.scrollBy((seen.offset - info.viewportStartOffset).toFloat())
            seen.offset + seen.size > info.viewportEndOffset -> list.scrollBy((seen.offset + seen.size - info.viewportEndOffset).toFloat())
        }
    }
    fun go(row: DsJumpRow?) {
        when (row) {
            is DsJumpRow.Item -> onGo(row.item)
            is DsJumpRow.More -> expanded = expanded + row.group
            else -> Unit
        }
    }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        // The phone's Back: there is no Esc key and nothing outside to tap.
        if (phone) {
            JumpBack(onDismiss)
        }
        DsTextField(
            query,
            // Typing starts again: groups opened with "Show N more" close (the web's wide = {} on input).
            { query = it; expanded = emptySet() },
            Modifier
                .weight(1f)
                .focusRequester(focus)
                .onPreviewKeyEvent { e ->
                    if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                    when (e.key) {
                        // Up and Down go round, as the web's do.
                        Key.DirectionDown -> { if (picks.isNotEmpty()) at = (at + 1) % picks.size; true }
                        Key.DirectionUp -> { if (picks.isNotEmpty()) at = (at - 1 + picks.size) % picks.size; true }
                        Key.Enter, Key.NumPadEnter -> { go(picks.getOrNull(at)?.let { rows[it] }); true }
                        Key.Escape -> { onDismiss(); true }
                        else -> false
                    }
                },
            placeholder = "Jump to a panel, card or chat",
            leadingIcon = "search",
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { go(picks.getOrNull(at)?.let { rows[it] }) }),
            // The Esc keycap closes the list when it is tapped too (the web's data-ds-close).
            trailing = if (phone) null else ({ DsKeycap("Esc", onClick = onDismiss) }),
        )
      }
        if (rows.isEmpty()) {
            Text(if (query.isBlank()) "Nothing to jump to yet" else dsJumpEmpty(query), style = DsType.Control.copy(color = DsColors.T2), modifier = Modifier.padding(horizontal = DsDimens.S2, vertical = DsDimens.S3))
        } else {
            LazyColumn(state = list, modifier = Modifier.fillMaxWidth()) {
                itemsIndexed(rows, key = { i, r -> if (r is DsJumpRow.Item) "i:" + r.item.key else "$i:$r" }) { i, r ->
                    when (r) {
                        is DsJumpRow.Head -> Text(r.group, style = DsType.Meta, modifier = Modifier.padding(start = DsDimens.S2, end = DsDimens.S2, top = DsDimens.S2, bottom = DsDimens.S1).semantics { heading() })
                        is DsJumpRow.Item -> JumpItem(r.item.icon, r.item.title, r.item.meta, picks.getOrNull(at) == i, picture = r.item.picture, letters = r.item.letters) { onGo(r.item) }
                        // "Show N more" has no icon, as on the web.
                        is DsJumpRow.More -> JumpItem(null, "Show ${r.count} more", "", picks.getOrNull(at) == i) { expanded = expanded + r.group }
                    }
                }
            }
        }
    }
}

/** The phone's Back (ds-jump__back): arrow-left 18 in --t2, in a 40 square, radius 8; pressed --bg3. */
@Composable
private fun JumpBack(onClick: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    Box(
        Modifier
            .dsFocusRing(focused, DsDimens.ShapeCtl)
            .size(DsDimens.JumpBack)
            .background(dsColor(if (pressed) DsColors.Pressed else Color.Transparent), DsDimens.ShapeCtl)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = "Back" },
        contentAlignment = Alignment.Center,
    ) {
        DsIcon("arrow-left", size = DsDimens.JumpBackIcon, tint = DsColors.T2)
    }
}

/**
 * One item (the web's ds-mi ds-jump__it): radius 6, padding 8, 10 between, an icon at 13 in --t3 centred in a 16
 * box (a project's 16 picture fills the box), the title
 * 13 / 400 truncating, the meta 12 --t3 at its right (at most 45% of the row). At least 44 high (the touch size of
 * a ds-mi; 36 with a mouse on the web). The highlighted one, and a pressed one, on --bg3; keyboard focus adds the
 * ring inside the item. No ripple.
 */
@Composable
private fun JumpItem(icon: String?, title: String, meta: String, on: Boolean, picture: String? = null, letters: String? = null, onClick: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    BoxWithConstraints {
        val maxMeta = maxWidth * .45f
        Row(
            Modifier
                .dsFocusRing(focused, DsDimens.ShapeMenuItem, inside = true)
                .fillMaxWidth()
                .heightIn(min = DsDimens.Touch)
                .background(dsColor(if (on || pressed || focused) DsColors.Selected else Color.Transparent), DsDimens.ShapeMenuItem)
                .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onClick)
                .semantics { selected = on }
                .padding(horizontal = DsDimens.MiPad),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.MiGap),
        ) {
            // The leading mark in a fixed 16 box, so every title starts on one line (F288): a project's own picture
            // at 16 fills it (the design system's one picture wherever a project appears); an icon sits at 13 in its middle.
            if (letters != null || icon != null) Box(Modifier.size(DsDimens.JumpIconBox), contentAlignment = Alignment.Center) {
                if (letters != null) DsProjectPicture(picture, letters, DsPicSize.S16)
                else if (icon != null) DsIcon(icon, size = DsDimens.JumpIcon, tint = DsColors.T3)
            }
            // The title is 14 on the phone (design system README 27), 13 on a wider screen; the row at least 44 on both.
            Text(title, style = if (dsPhone()) DsType.Body else DsType.Control, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            if (meta.isNotEmpty()) Text(meta, style = DsType.Meta, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = maxMeta))
        }
    }
}
