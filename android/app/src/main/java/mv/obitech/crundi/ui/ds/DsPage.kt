package mv.obitech.crundi.ui.ds

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.InlineTextContent
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mv.obitech.crundi.ui.components.ownScrollBox
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The frame every tab of redesign phase 7c is built from (docs/build/redesign-7c.md, 1.1 and 1.2; the web's ds-page,
 * ds-cols, ds-set, ds-search, ds-pre and ds-kv): the bar with its search, the page and its column, the list beside
 * its detail, the setting row, the output box and the key and value row. The states (nothing here, loading, failed)
 * are in DsStates.kt, the notice is DsAlertLine (DsToneAlert.kt), the hidden field is DsSecretField. Still once
 * drawn: nothing here moves by itself.
 */

/** The frame's sizes, number for number with the web's ds.css: scripts/fixtures/page-components.json (DsWhenTest holds the two together). */
object DsPageDimens {
    // ds-page: a column of at most 880 (720 for a form), centred; 16 round it, 12 on the phone, none for a phone's
    // list; 24 between sections.
    val ColumnMax = 880.dp
    val FormMax = 720.dp
    val Pad = DsDimens.S4
    val PadPhone = DsDimens.S3
    val SectionGap = DsDimens.S6
    /** The foot: 12 above and below its buttons, which on the phone are 40 high and share the row. */
    val FootPadV = DsDimens.S3
    val FootButtonPhone = DsDimens.HField

    // ds-cols: the list 300 (240 for Settings) with 8 round it (none on the phone), a hairline, the detail; both from 760
    // of the panel's own width.
    val ListPad = DsDimens.S2
    val ListW = 300.dp
    val ListWSettings = 240.dp
    val TwoFrom = 760.dp
    /** A page's icon in Settings' list. */
    val NavIcon = 15.dp

    // ds-set: at least 48, 56 on the phone; the label 13 / 500 (14) over the desc 12.5 and what is wrong, 12, 2 apart;
    // what it sets is at the end, 16 away, or under the words (8) with `stack`.
    val SetMin = DsDimens.HRow
    val SetMinPhone = 56.dp
    val SetPadH = DsDimens.S3
    val SetPadV = DsDimens.S2
    val SetInset = DsDimens.S3
    val SetPadVStack = DsDimens.S3
    val SetGap = DsDimens.S4
    val SetStackGap = DsDimens.S2
    val SetLineGap = DsDimens.S05
    val SetText = 13.sp
    val SetTextPhone = 14.sp
    val SetChevron = 14.dp
    const val SetBriefLines = 2
    /** A field at the row's end (a select fills what it is given), and the most a value in words takes. */
    val SetControlW = 200.dp
    val SetControlWPhone = 152.dp
    /** A field for a number of a few digits, its unit after it. */
    val NumberW = 72.dp
    val SetValueMax = 260.dp
    val SetValueMaxPhone = 160.dp

    // ds-search: a field of 28 with a 13 icon, 220 wide in the bar; on the phone and in a panel under 560 an icon that
    // opens a row of 48 under the bar with a field of 32.
    val SearchW = 220.dp
    val SearchIcon = 13.dp
    val SearchIconUnder = 560.dp
    val SearchRowH = DsDimens.HRow
    val SearchRowPadH = DsDimens.S3
    val SearchRowField = DsDimens.HCtl

    // ds-pre: mono 12 / 1.5 on --bg0, radius 8, padding 8 12 (36 at the end beside Copy, which is 4 from the corner), at
    // most 320 high; within 24 of its end it still follows it.
    val OutMaxH = 320.dp
    val OutPadH = DsDimens.S3
    val OutPadV = DsDimens.S2
    val OutPadCopy = 36.dp
    val OutCopyInset = DsDimens.S1
    val OutEndSlack = 24.dp
    val OutText = DsType.Meta.merge(DsType.Figures).copy(fontSize = 12.sp, lineHeight = 18.sp, color = DsColors.T1)

    // ds-kv: 32 a row with a hairline over it, padding 6 12, the key 12.5 / 1.5 --t2 in 140 (112), the value mono 12.5 --t1.
    val KvMin = DsDimens.HCtl
    val KvKeyW = 140.dp
    val KvKeyWPhone = 112.dp
    /** The 6 in two halves, the row's and the words' own: with a 24 button beside them the row is still 32. */
    val KvPadV = 3.dp
    val KvTextPadV = 3.dp
    val KvText = DsType.Desc.copy(lineHeight = 18.75.sp)

    /** The bar's Back on the phone: 44. */
    val Back = DsDimens.Touch
    /** How long "Copied" stays on a copy button. */
    const val CopiedMs = 1500L
}

/** A form's or a page's field: 32 high, 40 on the phone (1.1, Form). */
@Composable
fun dsFieldHeight(phone: Boolean = dsPhone()): Dp = if (phone) DsDimens.HField else DsPlanningDimens.Field32

// ─── The bar and its search ───

/** A tab's search: what is typed, and whether the phone's row for it is open. [rememberDsSearch] keeps one. */
@Stable
class DsSearch(query: String = "", open: Boolean = false) {
    var query by mutableStateOf(query)
    var open by mutableStateOf(open)
    /** What to look for, without the spaces round it; empty shows everything. */
    val text: String get() = query.trim()
    fun close() { query = ""; open = false }
}

/** The search of a tab, kept when the phone turns and while its detail is open. */
@Composable
fun rememberDsSearch(): DsSearch = rememberSaveable(saver = listSaver(save = { listOf(it.query, it.open) }, restore = { DsSearch(it[0] as String, it[1] as Boolean) })) { DsSearch() }

/**
 * The search field (the web's ds-search): 28 high ([height]), a 13 search icon, and a clear button once something is
 * typed. It filters as one types; Esc on a keyboard clears it, and on an empty one is [onEsc] (the phone's row closes).
 */
@Composable
fun DsSearchField(
    value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier, placeholder: String = "Search",
    height: Dp = DsPlanningDimens.Field28, focus: FocusRequester? = null, onEsc: (() -> Unit)? = null,
) = DsSmallField(
    value, onChange,
    modifier.onPreviewKeyEvent { e ->
        if (e.key != Key.Escape || (value.isEmpty() && onEsc == null)) return@onPreviewKeyEvent false
        if (e.type == KeyEventType.KeyDown) { if (value.isNotEmpty()) onChange("") else onEsc?.invoke() }
        true
    },
    placeholder = placeholder, leading = "search", leadingSize = DsPageDimens.SearchIcon, height = height, focus = focus,
    trailing = if (value.isEmpty()) null else { { DsIconButton("x", "Clear the search", { onChange("") }, row = true) } },
)

/**
 * The first row of a tab (1.1, Bar): 48, over DsScreenBar. At the start [left]: a segment, a filter or one line of
 * state ("3 of 7 running"). The tab's [title] is shown on the phone only, 15 / 500, before [left]: on a wide screen
 * the tab strip says it. With [onBack] the bar is a detail's: Back and the thing's name at every width. Then the
 * [search], then [actions]: ghost icon buttons, at most one primary; what does not fit goes in "…".
 *
 * [titleLead] is a picture before the title; [titleAlways] shows the title where nothing else names the thing (a detail
 * beside its list).
 *
 * The search is a field of 220 in the bar; on the phone, and in a panel under 560, an icon that opens a full-width row
 * under it, which Back, Esc or the icon closes (and clears: a list never stays filtered by words that cannot be seen).
 */
@Composable
fun DsPageBar(
    title: String, modifier: Modifier = Modifier, onBack: (() -> Unit)? = null, search: DsSearch? = null, searchHint: String = "Search",
    phone: Boolean = dsPhone(), titleLead: (@Composable () -> Unit)? = null, titleAlways: Boolean = false,
    /** The phone's search row is open and the bar's count needs the room: the name steps aside (Mindmap, UAT 7c). */
    titleHidden: Boolean = false,
    left: (@Composable RowScope.() -> Unit)? = null, actions: (@Composable RowScope.() -> Unit)? = null,
) = BoxWithConstraints(modifier.fillMaxWidth()) {
    val small = phone || maxWidth < DsPageDimens.SearchIconUnder
    Column {
        DsScreenBar(
            padStart = if (onBack == null) DsPlanningDimens.BarPadStart else if (phone) DsDimens.S1 else DsDimens.S2,
            crumbs = {
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(if (onBack == null) DsPlanningDimens.BarGap else if (phone) DsDimens.S1 else DsDimens.S2)) {
                    if (onBack != null) {
                        if (phone) BackButton(onBack) else DsIconButton("arrow-left", "Back", onBack)
                    }
                    if (titleLead != null) titleLead()
                    if (!titleHidden && (phone || titleAlways || onBack != null)) Text(
                        title, style = if (phone) DsType.PhTitlePhone else DsType.Label, maxLines = 1, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false).semantics { heading() },
                    )
                    if (left != null) left()
                }
            },
            actions = if (search == null && actions == null) null else {
                {
                    if (search != null) {
                        if (small) DsIconButton("search", searchHint, { if (search.open) search.close() else search.open = true }, on = search.open || search.query.isNotEmpty(), phone = phone)
                        else DsSearchField(search.query, { search.query = it }, Modifier.width(DsPageDimens.SearchW), placeholder = searchHint)
                    }
                    if (actions != null) actions()
                }
            },
        )
        if (search != null && small && (search.open || search.query.isNotEmpty())) DsSearchRow(search, searchHint)
    }
}

/** The phone's Back in a bar: arrow-left 18 in a 44 square. */
@Composable
private fun BackButton(onBack: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    Box(
        Modifier.dsFocusRing(focused, DsDimens.ShapeCtl, inside = true).size(DsPageDimens.Back).background(dsColor(if (pressed) DsColors.Pressed else Color.Transparent), DsDimens.ShapeCtl)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClick = onBack).semantics { contentDescription = "Back" },
        contentAlignment = Alignment.Center,
    ) { DsIcon("arrow-left", size = DsDimens.IconSheet, tint = DsColors.T2) }
}

/** The phone's search row under the bar: the field over the whole width, focused as it opens. */
@Composable
private fun DsSearchRow(search: DsSearch, hint: String) {
    val focus = remember { FocusRequester() }
    // Not when it comes back with something typed (the phone turned): the keyboard would jump up.
    LaunchedEffect(Unit) { if (search.query.isEmpty()) runCatching { focus.requestFocus() } }
    BackHandler { search.close() }
    Box(Modifier.fillMaxWidth().dsEdge(top = false).heightIn(min = DsPageDimens.SearchRowH).padding(horizontal = DsPageDimens.SearchRowPadH), contentAlignment = Alignment.Center) {
        DsSearchField(search.query, { search.query = it }, Modifier.fillMaxWidth(), placeholder = hint, height = DsPageDimens.SearchRowField, focus = focus, onEsc = search::close)
    }
}

/** A hairline along the bottom edge (or the [top]). */
internal fun Modifier.dsEdge(top: Boolean): Modifier = drawBehind {
    val h = DsDimens.Hairline.toPx()
    val y = if (top) h / 2 else size.height - h / 2
    drawLine(DsColors.Line, Offset(0f, y), Offset(size.width, y), h)
}

// ─── The page ───

/** How wide a page's column may get: 880, a form's 720, or the whole page. */
enum class DsPageWidth(val max: Dp) { Column(DsPageDimens.ColumnMax), Form(DsPageDimens.FormMax), Wide(Dp.Infinity) }

/**
 * A tab's page under its bar (the web's ds-page and ds-page__col): one scroller, its column at most [width] wide and
 * centred, 16 round it (12 on the phone), the sections in it 24 apart. [flush]: a list, which on the phone takes the
 * whole width with nothing round it. [foot]: the page's buttons (Save, and Cancel before it), at the end of a row
 * that stays in view under the scroller and over the keyboard; on the phone they share it, 40 high. [overFoot]: what
 * must be seen with the foot (a refusal from the server), over it and out of the scroller, so it is never scrolled away.
 *
 * For a list that may be long use [DsListPage], which draws only the rows on screen.
 */
@Composable
fun DsPage(
    modifier: Modifier = Modifier, width: DsPageWidth = DsPageWidth.Column, flush: Boolean = false, phone: Boolean = dsPhone(),
    foot: (@Composable () -> Unit)? = null, overFoot: (@Composable () -> Unit)? = null, scroll: ScrollState = rememberScrollState(), content: @Composable ColumnScope.() -> Unit,
) {
    val pad = pagePad(phone, flush)
    Column(modifier.fillMaxSize().imePadding()) {
        Box(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(pad), contentAlignment = Alignment.TopCenter) {
            Column(Modifier.widthIn(max = width.max).fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsPageDimens.SectionGap), content = content)
        }
        if (overFoot != null) Box(Modifier.fillMaxWidth().padding(horizontal = pagePad(phone, false)).padding(bottom = DsDimens.S2), contentAlignment = Alignment.TopCenter) {
            Box(Modifier.widthIn(max = width.max).fillMaxWidth()) { overFoot() }
        }
        if (foot != null) Box(Modifier.fillMaxWidth().dsEdge(top = true).padding(horizontal = pagePad(phone, false), vertical = DsPageDimens.FootPadV), contentAlignment = Alignment.TopCenter) {
            if (phone) DsFootShare(Modifier.fillMaxWidth(), minHeight = DsPageDimens.FootButtonPhone, content = foot)
            else Row(
                Modifier.widthIn(max = width.max).fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.End),
            ) { foot() }
        }
    }
}

/** [DsPage] for a list: the same column and padding, but only the rows on screen are made. Its rows set their own gaps. [inColumns]: it is a DsTwoPane's list, with 8 round it. */
@Composable
fun DsListPage(
    modifier: Modifier = Modifier, width: DsPageWidth = DsPageWidth.Column, flush: Boolean = true, inColumns: Boolean = false, phone: Boolean = dsPhone(),
    state: LazyListState = rememberLazyListState(), content: LazyListScope.() -> Unit,
) = BoxWithConstraints(modifier.fillMaxSize().imePadding()) {
    val pad = if (inColumns && !phone) DsPageDimens.ListPad else pagePad(phone, flush)
    val side = if (width.max == Dp.Infinity) pad else maxOf(pad, (maxWidth - width.max) / 2)
    LazyColumn(Modifier.fillMaxSize(), state = state, contentPadding = PaddingValues(horizontal = side, vertical = pad), content = content)
}

private fun pagePad(phone: Boolean, flush: Boolean): Dp = if (!phone) DsPageDimens.Pad else if (flush) 0.dp else DsPageDimens.PadPhone

// ─── A list beside its detail ───

/**
 * A list and the thing opened from it (the web's ds-cols), by the panel's own width: from 760 the list ([listWidth])
 * at the start, a hairline and the detail; under it one at a time. [open] is what is open (its id), or null: then a
 * wide panel shows [none] in the detail's place and a narrow one the list. Under 760 Android's Back is [onBack], one
 * step up; the list keeps its scroll while the detail is over it.
 *
 * `list` and `detail` are told whether both show: the list then marks the open row, the detail has no Back.
 */
@Composable
fun <T : Any> DsTwoPane(
    open: T?, onBack: () -> Unit, modifier: Modifier = Modifier, listWidth: Dp = DsPageDimens.ListW, none: @Composable () -> Unit = {},
    /** The panel's width from which both show (Workers: 900, its list 360). */
    from: Dp = DsPageDimens.TwoFrom,
    list: @Composable (both: Boolean) -> Unit, detail: @Composable (open: T, both: Boolean) -> Unit,
) = BoxWithConstraints(modifier.fillMaxSize()) {
    val both = maxWidth >= from
    val kept = rememberSaveableStateHolder()
    BackHandler(enabled = !both && open != null, onBack = onBack)
    // One place for each at every width, so turning the phone or resizing a pane loses nothing in them.
    Row(Modifier.fillMaxSize()) {
        if (both || open == null) Box(if (both) Modifier.width(listWidth).fillMaxHeight() else Modifier.weight(1f).fillMaxHeight()) {
            kept.SaveableStateProvider("list") { list(both) }
        }
        if (both) Box(Modifier.width(DsDimens.Hairline).fillMaxHeight().background(DsColors.Line))
        if (both || open != null) Box(Modifier.weight(1f).fillMaxHeight()) {
            if (open == null) none() else key(open) { detail(open, both) }
        }
    }
}

// ─── The setting row ───

/**
 * A row of settings in a list card (the web's ds-set; put it in a DsListCard without a title): the [label] at 13 /
 * 500, a [desc] at 12.5 in --t2 under it only when the label does not say enough, and what it sets at the end: a
 * [control] (a button, a select: at most [controlW] wide, dsWhenWidth for a DsWhenField), or the [value] in words with a chevron when a touch ([onClick]) opens it (with a [control], the value stands before it). At least
 * 48 high, 56 on the phone. With [stack] the control is under the words over the whole width (a text field, an area).
 * [error] is what is wrong with it, under its words.
 *
 * A row that is a switch is [DsSettingSwitch]. [inset]: it belongs to the switch above it (the web's st-in).
 * [flat]: a row on the page, not in a card (the web's wk-set): no padding at its sides, and [edge] false for the first
 * one under its section's head, which has no hairline over it.
 */
@Composable
fun DsSettingRow(
    label: String, modifier: Modifier = Modifier, desc: String? = null, value: String? = null, onClick: (() -> Unit)? = null, stack: Boolean = false,
    enabled: Boolean = true, error: String? = null, controlW: Dp = if (dsPhone()) DsPageDimens.SetControlWPhone else DsPageDimens.SetControlW,
    interactionSource: MutableInteractionSource? = null, inset: Boolean = false, flat: Boolean = false, edge: Boolean = true, control: (@Composable () -> Unit)? = null,
) {
    val src = dsSource(interactionSource)
    val able = dsEnabled(enabled)
    val touch = if (onClick == null) Modifier else Modifier.clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onClick))
    val phone = dsPhone()
    val most = if (control != null) controlW else if (phone) DsPageDimens.SetValueMaxPhone else DsPageDimens.SetValueMax
    SettingFrame(label, desc, modifier, touch, src, onClick != null && able, enabled, stack && control != null, error, most, inset, flat = flat, edge = edge) {
        if (control != null && value == null) control()
        else if (control != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            Text(value.orEmpty(), style = DsType.Control.copy(color = DsColors.T2, fontSize = settingText(phone)), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            control()
        }
        else if (value != null || onClick != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (!value.isNullOrEmpty()) Text(value, style = DsType.Control.copy(color = DsColors.T2, fontSize = settingText(phone)), maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            if (onClick != null) DsIcon("chevron-right", size = DsPageDimens.SetChevron, tint = DsColors.T3)
        }
    }
}

/** A setting that is on or off: the whole row flips it, and is one switch for a screen reader. */
@Composable
fun DsSettingSwitch(
    label: String, checked: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier = Modifier, desc: String? = null,
    enabled: Boolean = true, error: String? = null, interactionSource: MutableInteractionSource? = null, inset: Boolean = false,
    flat: Boolean = false, edge: Boolean = true,
) {
    val src = dsSource(interactionSource)
    val able = dsEnabled(enabled)
    val touch = Modifier.toggleable(value = checked, interactionSource = src, indication = null, enabled = able, role = Role.Switch, onValueChange = { if (able) onChange(it) })
    SettingFrame(label, desc, modifier, touch, src, able, enabled, stack = false, error, DsPageDimens.SetControlW, inset, flat = flat, edge = edge) { DsSwitch(checked, null, label) }
}

/**
 * A row that opens a page of its own and tells what it is in somebody else's words (a skill's description, up to a
 * thousand characters): the [label] with a small [tag] (12, --t3) and the chevron on its line, and [desc] under them over
 * the row's whole width, two lines of it. The page it opens has the whole text.
 */
@Composable
fun DsSettingOpen(label: String, desc: String?, tag: String?, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, interactionSource: MutableInteractionSource? = null) {
    val src = dsSource(interactionSource)
    val able = dsEnabled(enabled)
    val touch = Modifier.clickable(interactionSource = src, indication = null, enabled = able, role = Role.Button, onClick = dsGuard(able, onClick))
    SettingFrame(label, desc, modifier, touch, src, able, enabled, stack = false, null, Dp.Unspecified, inset = false, brief = true) {
        if (!tag.isNullOrEmpty()) Text(tag, style = DsType.Meta, maxLines = 1, softWrap = false)
        DsIcon("chevron-right", size = DsPageDimens.SetChevron, tint = DsColors.T3)
    }
}

@Composable
private fun SettingFrame(
    label: String, desc: String?, modifier: Modifier, touch: Modifier, src: MutableInteractionSource, live: Boolean, enabled: Boolean,
    stack: Boolean, error: String?, most: Dp, inset: Boolean, brief: Boolean = false, flat: Boolean = false, edge: Boolean = true, end: @Composable () -> Unit,
) {
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    val able = dsEnabled(enabled)
    val phone = dsPhone()
    val words = @Composable { m: Modifier ->
        Column(m, verticalArrangement = Arrangement.spacedBy(DsPageDimens.SetLineGap)) {
            val name = @Composable { n: Modifier -> Text(label, style = DsType.Label.copy(fontSize = settingText(phone)), maxLines = if (brief) 1 else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis, modifier = n) }
            if (brief) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) { name(Modifier.weight(1f)); end() } else name(Modifier)
            if (!desc.isNullOrEmpty()) Text(desc, style = DsType.Desc, maxLines = if (brief) DsPageDimens.SetBriefLines else Int.MAX_VALUE, overflow = TextOverflow.Ellipsis)
            if (!error.isNullOrEmpty()) Text(error, style = DsType.Meta.copy(color = DsColors.Bad), modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        }
    }
    Column(
        modifier
            .fillMaxWidth()
            .background(dsColor(if (pressed && live) DsColors.Pressed else Color.Transparent))
            .then(if (edge) Modifier.dsEdge(top = true) else Modifier)
            .dsFocusRing(focused && live, DsDimens.ShapeCtl, inside = true)
            .then(touch)
            .heightIn(min = if (phone) DsPageDimens.SetMinPhone else DsPageDimens.SetMin)
            // The hairline over the row is part of its height, as DsListCardRow's.
            .padding(top = DsDimens.Hairline)
            .padding(horizontal = if (flat) 0.dp else DsPageDimens.SetPadH, vertical = if (stack) DsPageDimens.SetPadVStack else DsPageDimens.SetPadV).padding(start = if (inset) DsPageDimens.SetInset else 0.dp)
            .alpha(dsFade(enabled)),
        verticalArrangement = Arrangement.spacedBy(DsPageDimens.SetStackGap, Alignment.CenterVertically),
    ) {
        // The row has faded once: its control is disabled with it and does not fade again.
        CompositionLocalProvider(LocalDsEnabled provides able) {
            if (brief) words(Modifier.fillMaxWidth())
            else if (stack) {
                words(Modifier.fillMaxWidth())
                Box(Modifier.fillMaxWidth()) { end() }
            } else Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsPageDimens.SetGap)) {
                words(Modifier.weight(1f))
                Box(Modifier.widthIn(max = most), contentAlignment = Alignment.CenterEnd) { end() }
            }
        }
    }
}

private fun settingText(phone: Boolean) = if (phone) DsPageDimens.SetTextPhone else DsPageDimens.SetText

// ─── Output, and keys with values ───

/** One line of an output box; [bad] for what came on stderr. */
@Immutable
data class DsOutLine(val text: AnnotatedString, val bad: Boolean = false) {
    constructor(text: String, bad: Boolean = false) : this(AnnotatedString(text), bad)
}

/** The box over a whole text, a line at a time. */
@Composable
fun DsOutputBox(text: String, modifier: Modifier = Modifier, maxHeight: Dp? = DsPageDimens.OutMaxH, follow: Boolean = true, copy: Boolean = true, empty: String = "", wrap: Boolean = true) {
    val lines = remember(text) { if (text.isEmpty()) emptyList() else text.trimEnd('\n', '\r').lines().map { DsOutLine(it) } }
    DsOutputBox(lines, modifier, maxHeight, follow, copy, empty, wrap)
}

/**
 * Output or a log (the web's ds-pre): Geist Mono 12 / 1.5 on --bg0 with a hairline, radius 8, padding 8 12, long lines
 * wrapped, stderr in --bad; at most 320 high, or with [maxHeight] null as high as its place (a log's own page). It
 * keeps to its end as lines come until one scrolls up, and again once back at the end; [follow] off leaves it where
 * it is. The words can be selected; [copy] puts Copy in its corner. [empty] is what it says with no lines.
 */
@Composable
fun DsOutputBox(
    lines: List<DsOutLine>, modifier: Modifier = Modifier, maxHeight: Dp? = DsPageDimens.OutMaxH, follow: Boolean = true, copy: Boolean = true, empty: String = "",
    /** False: long lines stay on one line and the box scrolls sideways, every line together (a log with columns). */
    wrap: Boolean = true,
) {
    val across = androidx.compose.foundation.rememberScrollState()
    // It opens at its end.
    val state = rememberLazyListState(if (follow) (lines.size - 1).coerceAtLeast(0) else 0)
    var atEnd by remember { mutableStateOf(true) }
    val slack = with(LocalDensity.current) { DsPageDimens.OutEndSlack.roundToPx() }
    LaunchedEffect(state) { snapshotFlow { state.isScrollInProgress }.collect { moving -> if (!moving) atEnd = state.nearEnd(slack) } }
    LaunchedEffect(lines, follow) {
        if (follow && atEnd && lines.isNotEmpty()) {
            state.scrollToItem(lines.lastIndex)
            state.scrollBy(OUT_END)    // past the start of a last line taller than the box
        }
    }
    Box(modifier.fillMaxWidth().background(DsColors.Bg0, DsDimens.ShapeCtl).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCtl).padding(DsDimens.Hairline)) {
        if (lines.isEmpty()) {
            if (empty.isNotEmpty()) Text(empty, style = DsType.Meta, modifier = Modifier.padding(horizontal = DsPageDimens.OutPadH, vertical = DsPageDimens.OutPadV))
        } else SelectionContainer {
            LazyColumn(
                (if (maxHeight != null) Modifier.heightIn(max = maxHeight) else Modifier.fillMaxHeight()).fillMaxWidth().ownScrollBox(), state = state,
                contentPadding = PaddingValues(start = DsPageDimens.OutPadH, end = if (copy) DsPageDimens.OutPadCopy else DsPageDimens.OutPadH, top = DsPageDimens.OutPadV, bottom = DsPageDimens.OutPadV),
            ) {
                items(lines) { l ->
                    Text(
                        l.text, style = if (l.bad) DsPageDimens.OutText.copy(color = DsColors.Bad) else DsPageDimens.OutText, softWrap = wrap,
                        modifier = if (wrap) Modifier else Modifier.fillMaxWidth().horizontalScroll(across),
                    )
                }
            }
        }
        if (copy && lines.isNotEmpty()) DsCopyButton(
            { lines.joinToString("\n") { it.text.text } },
            Modifier.align(Alignment.TopEnd).padding(DsPageDimens.OutCopyInset).background(DsColors.Bg0, DsDimens.ShapeCtl),
        )
    }
}

private const val OUT_END = 1_000_000f

/** Is it at its end, or within [slack] pixels of it? */
private fun LazyListState.nearEnd(slack: Int): Boolean {
    if (!canScrollForward) return true
    val last = layoutInfo.visibleItemsInfo.lastOrNull() ?: return true
    return last.index == layoutInfo.totalItemsCount - 1 && last.offset + last.size - (layoutInfo.viewportEndOffset - layoutInfo.afterContentPadding) <= slack
}

/** Copy, 24 square: takes [text] when touched and shows a tick for a moment. [label] says what it copies. */
@Composable
fun DsCopyButton(text: () -> String, modifier: Modifier = Modifier, label: String = "Copy", onCopied: () -> Unit = {}) {
    val clip = LocalClipboardManager.current
    var copied by remember { mutableStateOf(0) }
    LaunchedEffect(copied) { if (copied > 0) { delay(DsPageDimens.CopiedMs); copied = 0 } }
    DsIconButton(if (copied > 0) "check" else "copy", if (copied > 0) "Copied" else label, { clip.setText(AnnotatedString(text())); copied++; onCopied() }, modifier, row = true)
}

/**
 * One fact in a list card (the web's ds-kv): 32 a row, the [name] at 12.5 in --t2, the [value] in mono 12.5 --t1 (in
 * Geist with [mono] off: words), wrapped where it is long, and selectable. [copy] for an address, a path or a key;
 * [end] for what stands at the row's end (a figure's line).
 */
@Composable
fun DsKeyValue(name: String, value: String, modifier: Modifier = Modifier, copy: Boolean = false, mono: Boolean = true, copyText: String = value, end: (@Composable RowScope.() -> Unit)? = null) {
    DsKeyValue(name, AnnotatedString(value), modifier, mono = mono) {
        if (copy && value.isNotEmpty()) DsCopyButton({ copyText }, label = "Copy ${name.lowercase()}")
        end?.invoke(this)
    }
}

/** [DsKeyValue] whose value has spans of its own, or something standing in its line ([inline]): an address as a link with its tag. */
@Composable
fun DsKeyValue(
    name: String, value: AnnotatedString, modifier: Modifier = Modifier, mono: Boolean = true, inline: Map<String, InlineTextContent> = emptyMap(),
    end: (@Composable RowScope.() -> Unit)? = null,
) {
    Row(
        modifier.fillMaxWidth().dsEdge(top = true).heightIn(min = DsPageDimens.KvMin).padding(top = DsDimens.Hairline).padding(horizontal = DsPageDimens.SetPadH, vertical = DsPageDimens.KvPadV),
        horizontalArrangement = Arrangement.spacedBy(DsPageDimens.SetGap),
    ) {
        Text(name, style = DsPageDimens.KvText, modifier = Modifier.width(if (dsPhone()) DsPageDimens.KvKeyWPhone else DsPageDimens.KvKeyW).padding(vertical = DsPageDimens.KvTextPadV))
        SelectionContainer(Modifier.weight(1f).padding(vertical = DsPageDimens.KvTextPadV)) {
            Text(value, style = (if (mono) DsPageDimens.KvText.merge(DsType.Figures) else DsPageDimens.KvText).copy(color = DsColors.T1), inlineContent = inline)
        }
        end?.invoke(this)
    }
}
