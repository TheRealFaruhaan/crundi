package mv.obitech.crundi.ui.workspace.files

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.BringIntoViewSpec
import androidx.compose.foundation.gestures.LocalBringIntoViewSpec
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isCtrlPressed
import androidx.compose.ui.input.key.isMetaPressed
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalCursorBlinkEnabled
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import kotlin.math.ceil
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsPlanningDimens
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** Text longer than this is coloured off the main thread, and is plain for the moment it takes. */
private const val COLOUR_LATER = 30_000
/** Longer than this it is read plain, and typed in plain past the second: colouring it at each key would lag. */
private const val COLOUR_READ = 400_000
private const val COLOUR_TYPED = 200_000

/** An open file under its name: what has to be said of it, the find bar, and the file itself. */
@Composable
internal fun DocView(store: FilesStore, d: FileDoc, phone: Boolean) {
    val focus = remember { FocusRequester() }
    Column(
        Modifier.fillMaxSize().imePadding()
            .onPreviewKeyEvent { e ->
                if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                val cmd = e.isCtrlPressed || e.isMetaPressed
                when {
                    cmd && e.key == Key.S -> { store.save(d); true }
                    cmd && e.key == Key.F && d.body == DocBody.Text -> { d.find = d.find ?: FindState(); true }
                    e.key == Key.Escape && d.find != null -> { d.find = null; runCatching { focus.requestFocus() }; true }
                    e.key == Key.F3 && d.find != null -> { d.find = d.find?.step(if (e.isShiftPressed) -1 else 1); true }
                    else -> false
                }
            },
    ) {
        DocBands(store, d, phone)
        if (d.body == DocBody.Text) d.find?.let { FindBar(store, d, it, phone) }
        // Focus stands on the file itself while it is only read, so that Ctrl F and Ctrl S are heard.
        Box(Modifier.weight(1f).fillMaxWidth().focusRequester(focus).focusable(enabled = !d.editing)) {
            when (val b = d.body) {
                DocBody.Loading -> Quiet("Loading…")
                is DocBody.Failed -> DsEmpty(b.title, icon = "alert-circle", body = b.why, actions = { DsButton("Try again", { store.load(d) }, small = true, icon = "refresh") })
                is DocBody.NotShown -> DsEmpty("This file cannot be shown here", icon = FileKinds.icon(d.name, false), body = b.why, actions = { DsButton("Download", { store.download(listOf(FileItem(d.name, d.path, false, d.size))) }, small = true, icon = "download") })
                DocBody.Text -> CodeView(d)
                is DocBody.Picture -> PictureView(b.picture, d.name, d.zoom, phone)
                is DocBody.Pdf -> PdfView(b.pages, d.zoom, phone)
            }
        }
    }
    LaunchedEffect(d) { if (!d.editing) runCatching { focus.requestFocus() } }
}

// ─── What is said over a file ───

@Composable
private fun DocBands(store: FilesStore, d: FileDoc, phone: Boolean) {
    if (d.gone) Band("${d.name} is no longer on disk", DsColors.Warn, phone) {
        if (d.editable && d.body == DocBody.Text) DsButton("Save to put it back", { store.save(d) }, small = !phone, busy = d.saving)
        DsButton("Close", { store.close(d) }, small = !phone, variant = DsButtonVariant.Ghost)
    } else if (d.changed) Band("It changed on disk since you opened it", DsColors.Warn, phone) {
        DsButton("Read it again", { store.takeDisk(d) }, small = !phone)
        DsButton("Keep mine", { d.changed = false }, small = !phone, variant = DsButtonVariant.Ghost)
    }
    d.failed?.let { why -> Band("Not saved: $why", DsColors.Bad, phone) { DsButton("Try again", { store.save(d) }, small = !phone) } }
    if (d.body == DocBody.Text) {
        if (d.notUtf8) Band("It is not in UTF-8, so it can be read here but not changed", DsColors.T3, phone)
        else if (d.outside) Band("Outside this project: read and download only", DsColors.T3, phone)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Band(text: String, tone: androidx.compose.ui.graphics.Color, phone: Boolean, acts: (@Composable () -> Unit)? = null) = FlowRow(
    Modifier.fillMaxWidth().heightIn(min = FilesDimens.Band).background(DsColors.Bg1)
        .drawBehind { val h = DsDimens.Hairline.toPx(); drawRect(DsColors.Line, Offset(0f, size.height - h), Size(size.width, h)) }
        .padding(horizontal = if (phone) DsDimens.S3 else DsDimens.S4, vertical = if (phone) DsDimens.S2 else DsDimens.S1),
    horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2, Alignment.CenterVertically), itemVerticalAlignment = Alignment.CenterVertically,
) {
    Row(Modifier.weight(1f).widthIn(min = FilesDimens.SearchW * .7f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
        DsIcon("alert-circle", size = FilesDimens.RowIcon, tint = tone)
        Text(text, style = DsType.Desc.copy(color = DsColors.T1))
    }
    if (acts != null) Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalAlignment = Alignment.CenterVertically) { acts() }
}

/** Find in the file, row for row as on the web: how many, the one before and after; while it is typed in, what takes its place; then how it is looked for. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FindBar(store: FilesStore, d: FileDoc, f: FindState, phone: Boolean) {
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    val high = if (phone) DsPlanningDimens.Field32 else DsPlanningDimens.Field28
    val plain = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, imeAction = ImeAction.Search)
    Column(
        Modifier.fillMaxWidth().background(DsColors.Bg1)
            .drawBehind { val h = DsDimens.Hairline.toPx(); drawRect(DsColors.Line, Offset(0f, size.height - h), Size(size.width, h)) }
            .padding(start = DsDimens.S3, end = DsDimens.S3, top = DsDimens.S2),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            DsSmallField(
                f.q, { store.findIn(d, it) },
                Modifier.weight(1f, fill = false).widthIn(max = FilesDimens.SearchW).onPreviewKeyEvent { e ->
                    if (e.type == KeyEventType.KeyDown && e.key == Key.Enter) { d.find = d.find?.step(if (e.isShiftPressed) -1 else 1); true } else false
                },
                placeholder = "Find", leading = "search", height = high, focus = focus, keyboard = plain,
                actions = KeyboardActions(onSearch = { d.find = d.find?.step(1) }),
                trailing = if (f.q.isEmpty()) null else { { Text(f.words, style = FilesDimens.Size, maxLines = 1, softWrap = false) } },
            )
            DsIconButton("chevron-up", "The one before", { d.find = f.step(-1) }, enabled = f.hits.isNotEmpty(), phone = phone)
            DsIconButton("chevron-down", "The next one", { d.find = f.step(1) }, enabled = f.hits.isNotEmpty(), phone = phone)
            DsIconButton("x", "Close Find", { d.find = null }, phone = phone)
        }
        if (d.editing) Row(Modifier.padding(top = DsDimens.S2), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            DsSmallField(
                f.put, { d.find = f.copy(put = it) },
                Modifier.weight(1f, fill = false).widthIn(max = FilesDimens.SearchW).onPreviewKeyEvent { e -> if (e.type == KeyEventType.KeyDown && e.key == Key.Enter) { store.replace(d, false); true } else false },
                placeholder = "Replace with", height = high, keyboard = plain.copy(imeAction = ImeAction.Done), actions = KeyboardActions(onDone = { store.replace(d, false) }),
            )
            DsButton("Replace", { store.replace(d, false) }, small = true, variant = DsButtonVariant.Ghost, enabled = f.hits.isNotEmpty())
            DsButton("All", { store.replace(d, true) }, small = true, variant = DsButtonVariant.Ghost, enabled = f.hits.isNotEmpty())
        }
        // Each box's touch reach is the space over and under it: with a gap as well the row stood 13 taller than the web's.
        FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S4)) {
            DsCheckbox(f.sameCase, { store.findAs(d, f.copy(sameCase = it)) }, label = "Match case")
            DsCheckbox(f.word, { store.findAs(d, f.copy(word = it)) }, label = "Whole word")
            DsCheckbox(f.regex, { store.findAs(d, f.copy(regex = it)) }, label = "Regular expression")
        }
    }
}

// ─── The text ───

/**
 * The file's text with its line numbers, coloured, as one text (a row for each line scrolled badly and could not be
 * selected across). Read, it is selected and copied from; typed in, it is a field that looks the same. Its caret
 * stands still: a blink would draw a still screen for as long as the file has the focus.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun CodeView(d: FileDoc) {
    val text = d.text.text
    val lang = FileCode.language(d.name)
    val inspect = LocalInspectionMode.current
    val lines = remember(text) { text.count { it == '\n' } + 1 }
    val numbers = remember(lines) { buildString { for (i in 1..lines) { if (i > 1) append('\n'); append(i) } } }
    val numberStyle = FilesDimens.Code.copy(color = DsColors.T3, textAlign = TextAlign.End)
    val density = LocalDensity.current
    val lineH = with(density) { FilesDimens.CodeLine.toPx() }
    val charW = with(density) { FilesDimens.CodeChar.toPx() }
    val top = with(density) { FilesDimens.CodeTop.toPx() }
    // As wide as the longest number needs, never under 40.
    val gutter: Dp = with(density) { maxOf(FilesDimens.CodeNumbers, (charW * lines.toString().length).toDp() + DsDimens.S2 + FilesDimens.CodeNumberEnd) }
    // The line the caret is on, while the text has the focus.
    var typing by remember(d) { mutableStateOf(false) }
    val line by remember(d) { derivedStateOf { if (d.editing && typing) lineOf(d.text.text, d.text.selection.start) else -1 } }
    val find = d.find

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val viewH = constraints.maxHeight
        val viewW = constraints.maxWidth
        // What is looked for comes into sight; so does the line a chat named.
        LaunchedEffect(d, find?.hits, find?.at) {
            val hit = find?.hits?.getOrNull(find.at) ?: return@LaunchedEffect
            toPlace(d, text, hit.from, lineH, charW, viewH, viewW, with(density) { gutter.toPx() })
        }
        LaunchedEffect(d, d.line, viewH) {
            if (d.line > 0) { val n = d.line; d.scroll.scrollTo(((n - 1) * lineH + top - viewH / 2f).toInt().coerceAtLeast(0)); d.line = 0 }
        }
        CompositionLocalProvider(LocalBringIntoViewSpec provides OnlyTheCaret) { Row(
            Modifier.fillMaxSize().verticalScroll(d.scroll)
                .drawBehind { if (line >= 0) drawRect(DsColors.Bg2, Offset(0f, top + line * lineH), Size(size.width, lineH)) }
                .padding(top = FilesDimens.CodeTop, bottom = FilesDimens.CodeBottom),
        ) {
            Box(Modifier.width(gutter)) {
                Text(numbers, style = numberStyle, softWrap = false, modifier = Modifier.fillMaxWidth().padding(end = FilesDimens.CodeNumberEnd))
                if (line >= 0) Text((line + 1).toString(), style = numberStyle.copy(color = DsColors.T1), modifier = Modifier.fillMaxWidth().padding(end = FilesDimens.CodeNumberEnd).offset { IntOffset(0, (line * lineH).toInt()) })
            }
            Box(Modifier.weight(1f).horizontalScroll(d.across).padding(start = DsDimens.S1, end = FilesDimens.CodeEnd)) {
                if (!d.editing) {
                    val plain = remember(text) { AnnotatedString(text) }
                    val now = remember(text, lang) { if (inspect || text.length <= COLOUR_LATER) FileCode.highlight(text, lang) else null }
                    val styled by produceState(now ?: plain, text, lang) {
                        value = now ?: if (text.length > COLOUR_READ) plain else withContext(Dispatchers.Default) { FileCode.highlight(text, lang) }
                    }
                    val shown = remember(styled, find) { if (styled.text == text) found(styled, find) else plain }
                    SelectionContainer { Text(shown, style = FilesDimens.Code, softWrap = false) }
                } else {
                    val colours = remember(lang, find?.hits, find?.at) { CodeColours(lang, find) }
                    CompositionLocalProvider(LocalCursorBlinkEnabled provides false) {
                        val focus = remember { FocusRequester() }
                        LaunchedEffect(d.wantsFocus) {
                            if (!d.wantsFocus) return@LaunchedEffect
                            d.wantsFocus = false
                            // The caret where the eye is: focus brings it into sight, and would leave the place that was read.
                            val first = (d.scroll.value / lineH).toInt()
                            if (first > 0) d.text = d.text.copy(selection = TextRange(startOfLine(d.text.text, first + 1)))
                            runCatching { focus.requestFocus() }
                        }
                        // The field has no scroller of its own to follow the caret with, so it is followed here, when it or the text changes.
                        var laid by remember { mutableStateOf<TextLayoutResult?>(null) }
                        val room by rememberUpdatedState(Size(viewW - with(density) { gutter.toPx() }, viewH.toFloat()))
                        LaunchedEffect(d) {
                            var was = d.text; var had = room
                            snapshotFlow { Triple(laid, d.text, room) }.collect { (l, t, r) ->
                                if (l == null || l.layoutInput.text.text != t.text) return@collect
                                val caret = l.getCursorRect(t.selection.end.coerceAtMost(t.text.length)).translate(with(density) { DsDimens.S1.toPx() }, top)
                                val moved = t.selection != was.selection || t.text != was.text
                                // The keyboard came up over the line that was tapped.
                                val covered = r.height < had.height && caret.top >= d.scroll.value && caret.bottom <= d.scroll.value + had.height
                                was = t; had = r
                                // All of it chosen is no place to go to.
                                if (typing && (moved || covered) && t.selection.length < t.text.length.coerceAtLeast(1)) follow(d, caret, r, charW * 2)
                            }
                        }
                        BasicTextField(
                            d.text, onTextLayout = { laid = it }, onValueChange = { v -> val other = v.text != d.text.text; d.text = v; if (other) d.find = d.find?.over(v.text) },
                            textStyle = FilesDimens.Code, cursorBrush = SolidColor(DsColors.T1), visualTransformation = colours,
                            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false),
                            modifier = Modifier.focusRequester(focus).onFocusChanged { typing = it.isFocused }.widthIn(min = with(density) { (viewW - gutter.toPx()).coerceAtLeast(0f).toDp() } - DsDimens.S1 - FilesDimens.CodeEnd).semantics { contentDescription = d.name },
                        )
                    }
                }
            }
        } }
    }
}

/**
 * The caret alone moves the text. A field that gains the focus asks for the whole of itself to be in sight as well,
 * which for a file larger than its place would only take the reader away from what was read.
 */
@OptIn(ExperimentalFoundationApi::class)
private val OnlyTheCaret = object : BringIntoViewSpec {
    override fun calculateScrollDistance(offset: Float, size: Float, containerSize: Float): Float = when {
        size >= containerSize || (offset >= 0f && offset + size <= containerSize) -> 0f
        offset < 0f -> offset
        else -> offset + size - containerSize
    }
}

/** The colours of the text as it is typed; what is found is marked over them. */
private class CodeColours(private val lang: String, private val find: FindState?) : VisualTransformation {
    private var last: TransformedText? = null
    override fun filter(text: AnnotatedString): TransformedText {
        // The caret moves far more often than the text changes.
        last?.let { if (it.text.text == text.text) return it }
        val c = if (text.length <= COLOUR_TYPED) FileCode.highlight(text.text, lang) else text
        return TransformedText(found(c, find), OffsetMapping.Identity).also { last = it }
    }
}

internal fun lineOf(text: String, at: Int): Int { var n = 0; for (i in 0 until at.coerceAtMost(text.length)) if (text[i] == '\n') n++; return n }

internal fun startOfLine(text: String, line: Int): Int { var i = 0; repeat(line) { val n = text.indexOf('\n', i); if (n < 0) return i; i = n + 1 }; return i }

private fun found(code: AnnotatedString, f: FindState?): AnnotatedString {
    if (f == null || f.hits.isEmpty()) return code
    val marks = f.hits.mapIndexedNotNull { i, h ->
        if (h.to > code.length || h.from == h.to) null
        else AnnotatedString.Range(SpanStyle(background = DsColors.Accent.copy(alpha = if (i == f.at) FilesDimens.FindHereAlpha else FilesDimens.FindAlpha)), h.from, h.to)
    }
    return AnnotatedString(code.text, code.spanStyles + marks)
}

/** Scrolls no more than it takes to have the caret in sight. */
private suspend fun follow(d: FileDoc, caret: Rect, room: Size, spare: Float) {
    val y = d.scroll.value; val x = d.across.value
    if (caret.top < y) d.scroll.scrollTo(caret.top.toInt()) else if (caret.bottom > y + room.height) d.scroll.scrollTo(ceil(caret.bottom - room.height).toInt())
    // Back to the start of the lines when the caret is in sight from there.
    if (caret.left - spare < x) { if (x > 0) d.across.scrollTo(if (caret.right + spare <= room.width) 0 else (caret.left - spare).toInt().coerceAtLeast(0)) }
    else if (caret.right + spare > x + room.width) d.across.scrollTo(ceil(caret.right + spare - room.width).toInt())
}

private suspend fun toPlace(d: FileDoc, text: String, at: Int, lineH: Float, charW: Float, viewH: Int, viewW: Int, gutter: Float) {
    val y = lineOf(text, at) * lineH
    if (y < d.scroll.value || y + lineH * 2 > d.scroll.value + viewH) d.scroll.scrollTo((y - viewH / 3f).toInt().coerceAtLeast(0))
    val x = (at - (text.lastIndexOf('\n', at - 1) + 1)) * charW
    val room = viewW - gutter
    if (x < d.across.value || x + charW * 8 > d.across.value + room) d.across.scrollTo((x - room / 2).toInt().coerceAtLeast(0))
}
