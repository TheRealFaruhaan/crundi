package mv.obitech.crundi.ui.widgets.native

import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsFieldError
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsTogglePill
import mv.obitech.crundi.ui.ds.DsWhen
import mv.obitech.crundi.ui.ds.DsWhenKind
import mv.obitech.crundi.ui.ds.dsWhenWords
import mv.obitech.crundi.ui.ds.DsWidgetDimens
import mv.obitech.crundi.ui.ds.DsWidgetType
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.time.YearMonth
import kotlin.math.round
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSelectPill
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.dsFieldBox
import mv.obitech.crundi.ui.panels.WidgetFormat
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsType

// ─── A field: its place in the store, its save, its check ───

/**
 * One input's binding (4.5): `bind`, else store.<form>.<id> inside a form, else store.<id>. Inside a form it
 * keeps a draft and saves on submit; a state path is local; a store path saves by the field's own rules.
 */
@androidx.compose.runtime.Stable
internal class NField(val rt: NativeRuntime, val path: String, val form: NativeForm?, val formKey: String?, val save: FieldSave) {
    val error = mutableStateOf<String?>(null)
    val focus = FocusRequester()
    /** Its whole frame, so it can be brought into view: by touch a button does not take the focus. */
    val place = BringIntoViewRequester()
    val isState get() = path.startsWith("state.")
    /** The files it takes (file, draw, camera, mic); null for any other field. */
    var files: CaptureField? = null

    /** What the store holds now came from another device or client, not from this copy. */
    val elsewhere get() = rt.fromElsewhere(path)

    /** The value it shows: a form's draft when it has one, else the bound value. */
    fun value(ctx: BindCtx): JsonElement? =
        if (form != null && formKey != null && form.drafts.containsKey(formKey)) form.drafts[formKey] else NativeBind.readPath(path, ctx)

    /** The person changed it: the error goes; a form keeps a draft, state is set, a store key saves now. */
    fun set(v: JsonElement?, saveNow: Boolean = true) {
        error.value = null
        save.edited()
        if (form != null && formKey != null) { form.drafts[formKey] = v; return }
        if (isState) { rt.launch { rt.setBind(path, v) }; return }
        // A value equal to what the store holds is not sent again.
        if (saveNow && !NativeBind.same(NativeBind.readPath(path, rt) ?: JsonNull, v ?: JsonNull)) save.save { rt.setBind(path, v) }
    }
}

@Composable
internal fun rememberField(c: JsonObject, validate: (JsonElement?) -> String?): NField {
    val rt = rt()
    val form = LocalNativeForm.current
    val id = c.s("id")
    val path = c.s("bind") ?: if (form != null) "store.${form.id}.${id ?: "field"}" else "store.${id ?: "field"}"
    val scope = rememberCoroutineScope()
    val f = remember(path, form) { NField(rt, path, form, form?.let { formFieldKey(path, it.id) }, FieldSave(scope, rt.clock)) }
    val key = id ?: path
    DisposableEffect(key, f) {
        rt.fields[key] = FieldReg(key, form?.id, { validate(f.value(rt)) }, f.error, f.save.status, f) { runCatching { f.focus.requestFocus() }; rt.launch { f.place.bringIntoView() } }
        onDispose { if (rt.fields[key]?.error === f.error) rt.fields.remove(key) }
    }
    return f
}

/** The label line (12 --t2; "Saving…" or "Saved" 12 --t3 at its end), the control, then its error or failed save. */
@Composable
internal fun NFieldFrame(c: JsonObject, ctx: BindCtx, f: NField?, modifier: Modifier = Modifier, label: String = boundText(c["label"], ctx), value: String? = null, disabled: Boolean = false, control: @Composable (Modifier) -> Unit) {
    val box = LocalNativeBox.current
    val start = box.cls != WidthClass.Narrow && NativeLayout.resolveString(c["labelAt"], box.cls) == "start"
    val status = f?.save?.status?.value ?: SaveStatus.Idle
    val words = saveWords(status)
    val err = f?.error?.value
    // A disabled text or date field: the whole field, label, value and edge, at reduced contrast (the web's
    // .wv-fld.is-disabled, F228); the other controls fade themselves.
    Column(modifier.fillMaxWidth().then(if (f != null) Modifier.bringIntoViewRequester(f.place) else Modifier).then(if (disabled) Modifier.alpha(DsDimens.DisabledAlpha) else Modifier), verticalArrangement = Arrangement.spacedBy(DsWidgetDimens.FieldLabelGap)) {
        if (start) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
                Text(label, style = DsWidgetType.FieldLabel, modifier = Modifier.width(SideLabelW), maxLines = 2, overflow = TextOverflow.Ellipsis)
                control(Modifier.weight(1f))
                if (words != null) Text(words, style = DsWidgetType.Meta)
                if (value != null) Text(value, style = DsWidgetType.Mono12.copy(color = DsColors.T1), maxLines = 1)
            }
        } else {
            // The label line: the label, then "Saving…" or "Saved", then the value (a slider's) at its end.
            if (label.isNotEmpty() || words != null || value != null) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                Text(label, style = DsWidgetType.FieldLabel, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (words != null) Text(words, style = DsWidgetType.Meta)
                if (value != null) Text(value, style = DsWidgetType.Mono12.copy(color = DsColors.T1), maxLines = 1)
            }
            control(Modifier.fillMaxWidth())
        }
        if (err != null) DsFieldError(err)
        else if (status is SaveStatus.Failed) DsFieldError(saveFailedWords(status.reason), actionLabel = NativeWords.RETRY, onAction = { f?.save?.retry() })
    }
}

// ─── button ───

/**
 * Verbs whose last letter doubles before -ing (F167, the same list as the web's): Submitting, Committing,
 * Beginning, Running, Stopping and the like; every other verb takes the plain rule.
 */
internal val BUSY_DOUBLED = setOf("run", "stop", "get", "set", "put", "plan", "ship", "drop", "chat", "log", "tag", "submit", "commit", "begin", "admit", "permit", "forget", "upset")

/** A button's busy words: the verb's -ing form ("Send" → "Sending…"), as results echo what was pressed. */
internal fun busyLabel(label: String): String {
    val w = label.trim().substringBefore(' ').ifEmpty { return "Working…" }
    val low = w.lowercase()
    val ing = when {
        low in BUSY_DOUBLED -> w + w.last() + "ing"
        low.endsWith("ie") -> w.dropLast(2) + "ying"
        low.endsWith("e") && !low.endsWith("ee") && low.length > 2 -> w.dropLast(1) + "ing"
        else -> w + "ing"
    }
    return "$ing…"
}

@Composable
internal fun NButton(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val box = LocalNativeBox.current
    val label = boundText(c["label"], ctx)
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf<String?>(null) }
    val action = c["action"]
    val variant = when (c.s("variant")) { "primary" -> DsButtonVariant.Primary; "ghost" -> DsButtonVariant.Ghost; "danger" -> DsButtonVariant.Danger; else -> DsButtonVariant.Default }
    val block = NativeLayout.resolveBool(c["block"], box.cls) == true
    val isDownload = (action as? JsonObject)?.s("kind") == "download"
    val press: () -> Unit = {
        failed = null
        val ids = c.a("check")?.mapNotNull { it.str() }.orEmpty()
        // A file it checks or takes along that is still on its way is waited for first.
        val files = NativeActions.attached(action)
        val coming = rt.onTheirWay { it.id in ids || it.field?.path in files }
        if (coming.isNotEmpty() || ids.isEmpty() || rt.check(ids)) rt.launch {
            busy = true
            try {
                if (coming.isNotEmpty() && (!rt.waitForFiles(coming) || (ids.isNotEmpty() && !rt.check(ids)))) return@launch
                failed = rt.runSteps(action, ctx)?.let { it.line ?: NativeWords.failed(it.error) }
            } finally { busy = false }
        }
    }
    val align = when (c.s("align")) { "center" -> Arrangement.Center; "end" -> Arrangement.End; else -> Arrangement.Start }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
        val inner = @Composable {
            if (isDownload) NDownloadButton(action as JsonObject, ctx, label, c.s("icon") ?: "download", variant, c.s("size") == "sm", disabled, block, if (block) Modifier.fillMaxWidth() else Modifier)
            else DsButton(if (busy) busyLabel(label) else label, press, if (block) Modifier.fillMaxWidth() else Modifier, variant = variant, small = c.s("size") == "sm", icon = c.s("icon"), busy = busy, enabled = !disabled)
        }
        if (c.s("align") != null && !block) Row(Modifier.fillMaxWidth(), horizontalArrangement = align) { inner() } else inner()
        failed?.let { DsAlertLine(DsAlertTone.Bad, it) }
    }
}

// ─── choice ───

private data class Opt(val value: JsonElement, val label: String, val icon: String?)

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun NChoice(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val multiple = c.b("multiple") == true
    val f = rememberField(c) { v -> checkValue(c, "choice", v) }
    val opts: List<Opt> = bound(c, ctx) {
        val from = c.o("from")
        if (from != null) NativeBind.items(from["items"], ctx).mapNotNull { r ->
            val o = r as? JsonObject ?: return@mapNotNull null
            val v = o[from.s("value") ?: "value"] ?: return@mapNotNull null
            Opt(v, WidgetFormat.toText(o[from.s("label") ?: "label"] ?: v), null)
        } else c.a("options").orEmpty().mapNotNull { e ->
            val o = e as? JsonObject ?: return@mapNotNull null
            val v = o["value"] ?: return@mapNotNull null
            Opt(v, NativeBind.evalText(o["label"], ctx).ifEmpty { WidgetFormat.toText(v) }, o.s("icon"))
        }
    }
    val value = bound(f, ctx) { f.value(ctx) }
    val chosen: List<JsonElement> = if (multiple) (value as? JsonArray)?.toList().orEmpty() else listOfNotNull(value.orNull())
    val style = c.s("style") ?: "auto"
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    val pick: (Opt) -> Unit = { o ->
        if (multiple) f.set(JsonArray(if (chosen.any { NativeBind.same(it, o.value) }) chosen.filterNot { NativeBind.same(it, o.value) } else chosen + o.value))
        else f.set(o.value)
    }
    NFieldFrame(c, ctx, f, modifier) { m ->
        val asMenu = style == "menu" || (style == "auto" && (if (multiple) opts.size > 8 else opts.size > 4))
        Box(m.focusRequester(f.focus).focusable()) {
            when {
                asMenu -> NChoiceMenu(opts, chosen, multiple, pick, disabled, f.error.value != null)
                !multiple && style != "pills" -> DsSegmented(opts.map { it.label }, opts.indexOfFirst { o -> chosen.any { NativeBind.same(it, o.value) } }, { i -> pick(opts[i]) }, enabled = !disabled)
                else -> FlowRow(horizontalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05), verticalArrangement = Arrangement.spacedBy(DsDimens.S1 + DsDimens.S05)) {
                    for (o in opts) DsTogglePill(o.label, chosen.any { NativeBind.same(it, o.value) }, { pick(o) }, icon = o.icon, enabled = !disabled, touch = LocalNativePhone.current)
                }
            }
        }
    }
}

@Composable
private fun NChoiceMenu(opts: List<Opt>, chosen: List<JsonElement>, multiple: Boolean, pick: (Opt) -> Unit, disabled: Boolean, isError: Boolean) {
    var open by remember { mutableStateOf(false) }
    val phone = LocalNativePhone.current
    val text = if (multiple) (if (chosen.isEmpty()) NativeWords.CHOOSE_MENU else if (chosen.size == 1) opts.firstOrNull { NativeBind.same(it.value, chosen[0]) }?.label ?: NativeWords.chosen(1) else NativeWords.chosen(chosen.size))
    else opts.firstOrNull { o -> chosen.any { NativeBind.same(it, o.value) } }?.label ?: NativeWords.CHOOSE_MENU
    Box {
        Box(if (isError) Modifier.border(DsDimens.Hairline, DsColors.Bad, DsWidgetDimens.ShapeBadge) else Modifier) {
            DsSelectPill(text, { open = true }, open = open, enabled = !disabled)
        }
        val isOn = { o: Opt -> chosen.any { NativeBind.same(it, o.value) } }
        if (open && phone) DsBottomSheet({ open = false }) {
            for (o in opts) DsSheetRow(o.icon, o.label, { pick(o); if (!multiple) open = false }, ticked = isOn(o))
        }
        else DsMenu(open, { open = false }) {
            for (o in opts) DsMenuItem(o.label, { pick(o); if (!multiple) open = false }, selected = isOn(o), icon = o.icon)
        }
    }
}

// ─── input ───

/** Blank as the web's isBlank: missing, null, "", [] or false. */
private fun isBlank(v: JsonElement?): Boolean = when (v) {
    null, JsonNull -> true
    is JsonPrimitive -> (v.isString && v.content.isEmpty()) || (!v.isString && v.content == "false")
    is JsonArray -> v.isEmpty()
    else -> false
}

/**
 * The check of a field's value (4.5), a port of the web's checkValue: the widget's own words ([c] error) first,
 * else the shared words. [kind] is the component's type (input, choice, rating, color, date, file, draw, camera,
 * mic, switch, stepper, slider).
 */
internal fun checkValue(c: JsonObject, kind: String, v: JsonElement?): String? {
    val own = c.s("error")
    fun said(w: String) = own ?: w
    if (isBlank(v) || (kind == "rating" && (NativeBind.toNumber(v) ?: 0.0) == 0.0 && !NativeBind.truthy(v))) {
        if (c.b("required") != true) return null
        return said(when (kind) {
            "choice", "rating", "color", "date", "switch" -> NativeWords.CHOOSE
            "file", "draw", "camera", "mic" -> NativeWords.ADD
            else -> NativeWords.FILL
        })
    }
    if (kind == "input" || kind == "stepper" || kind == "slider") {
        val isNum = c.s("kind") == "number" || kind != "input"
        if (isNum) {
            val n = NativeBind.toNumber(v) ?: return said(NativeWords.NUMBER)
            val lo = c.n("min"); val hi = c.n("max")
            fun t(d: Double) = WidgetFormat.toText(JsonPrimitive(d))
            if ((lo != null && n < lo) || (hi != null && n > hi)) return said(when {
                lo != null && hi != null -> NativeWords.range(t(lo), t(hi))
                lo != null -> NativeWords.least(t(lo))
                else -> NativeWords.most(t(hi!!))
            })
        } else {
            val text = when (v) { is JsonPrimitive -> v.content; else -> v.toString() }
            val n = text.codePointCount(0, text.length)
            c.n("minLength")?.let { if (n < it) return said(NativeWords.min(it.toInt())) }
            c.n("maxLength")?.let { if (n > it) return said(NativeWords.max(it.toInt())) }
            if (c.s("kind") == "email" && !Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$").matches(text)) return said(NativeWords.EMAIL)
            if (c.s("kind") == "url" && !Regex("^https?://[^\\s]+$", RegexOption.IGNORE_CASE).matches(text)) return said(NativeWords.URL)
            c.s("pattern")?.let { p -> runCatching { Regex("^(?:$p)$") }.getOrNull()?.let { if (!it.matches(text)) return said(NativeWords.PATTERN) } }
        }
    }
    return null
}

/** The check of a text input. */
internal fun checkInput(c: JsonObject, v: JsonElement?): String? = checkValue(c, "input", v)

/** What a text field's words are kept as: a number ("1,000" is 1000; nothing typed is no value) where it asks for one. */
internal fun inputValue(kind: String, t: String): JsonElement = when {
    kind != "number" -> JsonPrimitive(t)
    t.isBlank() -> JsonNull
    else -> t.replace(",", "").trim().toDoubleOrNull()?.takeIf { it.isFinite() }
        ?.let { d -> if (d == kotlin.math.floor(d) && kotlin.math.abs(d) < 1e15) JsonPrimitive(d.toLong()) else JsonPrimitive(d) } ?: JsonPrimitive(t)
}

@Composable
internal fun NInput(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val kind = c.s("kind") ?: "text"
    val f = rememberField(c) { v -> checkInput(c, v) }
    val value = bound(f, ctx) { f.value(ctx) }
    val stored = if (value == null || value == JsonNull) "" else WidgetFormat.toText(value)
    var own by remember(f) { mutableStateOf(stored) }
    var dirty by remember(f) { mutableStateOf(false) }
    var focused by remember(f) { mutableStateOf(false) }
    // Typed into a form or a state key since the caret came: what empties those (a sent form) shows at once.
    var kept by remember(f) { mutableStateOf(false) }
    val shown = shownText(stored, own, focused, dirty, standing = !kept && f.elsewhere, same = NativeBind.same(inputValue(kind, own), value))
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    val toValue: (String) -> JsonElement = { t -> inputValue(kind, t) }
    val commit = { if (dirty) { dirty = false; f.set(toValue(own)) } }
    // A text field saves 800 ms after the last key (also on blur and on Enter); inside a form it keeps a draft.
    if (dirty && f.form == null && !f.isState) LaunchedEffect(own) { delay(SaveTiming.TEXT_IDLE_MS); commit() }
    // Its width, 24 to 960 as the web's (F231).
    val width = c["width"]?.let { NativeLayout.resolveNumber(it, LocalNativeBox.current.cls) }?.coerceIn(24.0, 960.0)
    NFieldFrame(c, ctx, f, modifier, disabled = disabled) { m ->
        DsSmallField(
            shown,
            { t ->
                own = t; dirty = true; f.error.value = null; f.save.edited()
                if (f.form != null || f.isState) { dirty = false; kept = true; f.set(toValue(t)) }
            },
            (if (width != null) Modifier.widthIn(max = width.dp) else m),
            placeholder = boundText(c["placeholder"], ctx),
            mono = kind == "number",
            multiline = kind == "multiline",
            error = f.error.value,
            touch = LocalNativePhone.current,
            enabled = !disabled,
            keyboard = KeyboardOptions(
                keyboardType = when (kind) { "number" -> KeyboardType.Decimal; "email" -> KeyboardType.Email; "url" -> KeyboardType.Uri; else -> KeyboardType.Text },
                imeAction = if (kind == "multiline") ImeAction.Default else ImeAction.Done,
            ),
            actions = KeyboardActions(onDone = { commit() }),
            onFocus = { now -> if (focused && !now) commit(); if (now && !focused) { own = shown; kept = false }; focused = now },
            focus = f.focus,
        )
    }
}

// ─── date ───

/** A date field's words, the date and time picker's own: "Thu 24 Dec 2026", "14:00", both with a comma; nothing chosen, "Not set". */
internal fun dateWords(kind: String, v: String): AnnotatedString {
    if (v.isEmpty()) return AnnotatedString(NativeWords.NOT_SET)
    val time = if (kind == "date") "" else Regex("(\\d{2}):(\\d{2})").find(v)?.value.orEmpty()
    val words = dsWhenWords(if (kind == "time") "" else DsWhen.day(DsWhenKind.Date, v.take(10)), time)
    return if (words.isEmpty()) AnnotatedString(v) else words
}

/** What a date field asks for: its sheet's title without a label, and what a screen reader hears it opens. */
private fun dateAsks(kind: String) = if (kind == "time") NativeWords.CHOOSE_A_TIME else NativeWords.CHOOSE_A_DATE

/**
 * A date, a time or both (4.6), as the web's: one field showing the choice (the calendar or clock icon), and a
 * popover with the calendar, a Time row (hours : minutes, Done) and Clear.
 */
@Composable
internal fun NDate(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val rt = rt()
    val kind = c.s("kind")?.takeIf { it in setOf("date", "time", "datetime") } ?: "date"
    val f = rememberField(c) { v -> checkValue(c, "date", v) }
    val value = bound(f, ctx) { f.value(ctx).str().orEmpty() }
    val day = dayOf(value.takeIf { kind != "time" })
    val time = Regex("(\\d{2}):(\\d{2})").find(value)?.value.orEmpty()
    val min = bound(c["min"], ctx) { dayOf(NativeBind.evalValue(c["min"], ctx).str()) }
    val max = bound(c["max"], ctx) { dayOf(NativeBind.evalValue(c["max"], ctx).str()) }
    var open by remember { mutableStateOf(false) }
    val today = remember(rt.now) { java.time.Instant.ofEpochMilli(rt.now).atZone(rt.zone).toLocalDate() }
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    fun commit(v: String?) = f.set(v?.let { JsonPrimitive(it) } ?: JsonNull)
    NFieldFrame(c, ctx, f, modifier, disabled = disabled) { m ->
        Box(m) {
            val src = remember { MutableInteractionSource() }
            Row(
                Modifier.fillMaxWidth().dsFieldBox(LocalNativePhone.current, f.error.value != null)
                    .focusRequester(f.focus)
                    .clickable(src, null, enabled = !disabled, role = Role.Button, onClickLabel = dateAsks(kind)) { open = true }
                    .padding(horizontal = DsDimens.S3),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(DsDimens.FieldGap),
            ) {
                DsIcon(if (kind == "time") "clock" else "calendar", size = DsDimens.FieldIcon, tint = DsColors.T3)
                Text(dateWords(kind, value), style = DsType.Control.copy(color = if (value.isNotEmpty()) DsColors.T1 else DsColors.T3), maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            // The sheet (design system, 'The date and time sheets'): the field's label as its title with Clear at the
            // end of that line; the compact calendar and time fields centred; a full-width Done under the time.
            DsPopover(open, { open = false }, title = boundText(c["label"], ctx).ifEmpty { dateAsks(kind) }, alignEnd = false,
                headAction = { DsButton(NativeWords.CLEAR, { commit(null); open = false }, variant = DsButtonVariant.Ghost, small = true) }) {
                if (kind != "time") NCalendarGrid(YearMonth.from(day ?: today), day, today, emptyMap(), min, max, Modifier.padding(DsDimens.S1), picker = true) { d ->
                    if (kind == "date") { commit(d.toString()); open = false } else commit(d.toString() + "T" + time.ifEmpty { "09:00" })
                }
                if (kind != "date") NTimeRow(time, f) { t -> commit(if (kind == "time") t else (day ?: today).toString() + "T" + t); open = false }
            }
        }
    }
}

/** The popover's Time row (D8): "Time", hours : minutes as two small mono fields, Done; a time out of range is the field's error. */
@Composable
private fun NTimeRow(time: String, f: NField, onTime: (String) -> Unit) {
    var h by remember(time) { mutableStateOf(time.substringBefore(':', "")) }
    var mi by remember(time) { mutableStateOf(time.substringAfter(':', "")) }
    fun done() {
        val ok = Regex("^\\d{1,2}$")
        if (!ok.matches(h) || !ok.matches(mi)) { f.error.value = NativeWords.TIME_RANGE; return }
        f.error.value = null
        onTime("%02d:%02d".format(h.toInt().coerceIn(0, 23), mi.toInt().coerceIn(0, 59)))
    }
    // The compact hour and minute fields centred, ':' between; under them a full-width primary Done
    // (owner, 20 Dec: "keep the good UI and center it").
    androidx.compose.foundation.layout.Column(Modifier.fillMaxWidth().padding(DsDimens.S1), verticalArrangement = Arrangement.spacedBy(DsDimens.S3), horizontalAlignment = Alignment.CenterHorizontally) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S1)) {
            val k = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done)
            DsSmallField(h, { t -> h = t.filter { it.isDigit() }.take(2) }, Modifier.width(HourW).semantics { contentDescription = NativeWords.HOURS }, placeholder = "09", mono = true, touch = LocalNativePhone.current, keyboard = k, actions = KeyboardActions(onDone = { done() }))
            Text(":", style = DsWidgetType.Mono13)
            DsSmallField(mi, { t -> mi = t.filter { it.isDigit() }.take(2) }, Modifier.width(HourW).semantics { contentDescription = NativeWords.MINUTES }, placeholder = "00", mono = true, touch = LocalNativePhone.current, keyboard = k, actions = KeyboardActions(onDone = { done() }))
        }
        DsButton(NativeWords.DONE, { done() }, Modifier.fillMaxWidth().heightIn(min = DsDimens.Touch), variant = DsButtonVariant.Primary)
    }
}

// ─── slider ───

@Composable
internal fun NSlider(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val f = rememberField(c) { v -> checkValue(c, "slider", v) }
    val lo = c.n("min") ?: 0.0
    val hi = (c.n("max") ?: 100.0).let { if (it <= lo) lo + 1 else it }
    val step = c.n("step")?.takeIf { it > 0 }
    val stored = bound(f, ctx) { NativeBind.toNumber(f.value(ctx)) ?: lo }
    var drag by remember(f) { mutableStateOf<Double?>(null) }
    val v = drag ?: stored
    val fmt = c.s("format").orEmpty()
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    fun snapTo(x: Double): Double { val s = step ?: return x.coerceIn(lo, hi); return (lo + round((x - lo) / s) * s).coerceIn(lo, hi) }
    fun numJson(x: Double): JsonPrimitive = if (x == kotlin.math.floor(x)) JsonPrimitive(x.toLong()) else JsonPrimitive(x)
    var pressed by remember { mutableStateOf(false) }
    val still = LocalInspectionMode.current
    val knob by animateFloatAsState(if (pressed) DsWidgetDimens.KnobPressed else 1f, if (still) snap() else tween(DsMotion.Fast), label = "n-knob")
    val ticks = step?.let { ((hi - lo) / it).toInt() }?.takeIf { it in 1..11 }
    NFieldFrame(c, ctx, f, modifier, value = if (c.b("showValue") != false) NativeBind.format(numJson(v), fmt, ctx) else null) { m ->
        Row(m, verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.weight(1f).height(if (LocalNativePhone.current) DsDimens.Touch else DsDimens.HCtl)
                    .focusRequester(f.focus).focusable()
                    .semantics {
                        contentDescription = boundTextNoCompose(c, ctx)
                        progressBarRangeInfo = ProgressBarRangeInfo(v.toFloat(), lo.toFloat()..hi.toFloat(), ticks ?: 0)
                        setProgress { t -> f.set(numJson(snapTo(t.toDouble()))); true }
                    }
                    .then(if (disabled) Modifier else Modifier
                        .pointerTaps { x, w -> f.set(numJson(snapTo(lo + (x / w).coerceIn(0f, 1f) * (hi - lo)))) }
                        .pointerDrags(
                            onStart = { pressed = true },
                            onMove = { x, w -> drag = snapTo(lo + (x / w).coerceIn(0f, 1f) * (hi - lo)) },
                            onEnd = { pressed = false; drag?.let { f.set(numJson(it)) }; drag = null },
                        )),
                contentAlignment = Alignment.CenterStart,
            ) {
                val frac = ((v - lo) / (hi - lo)).toFloat().coerceIn(0f, 1f)
                Canvas(Modifier.fillMaxWidth().height(DsWidgetDimens.Knob * DsWidgetDimens.KnobPressed)) {
                    nTrack(frac, knob, ticks)
                }
            }
        }
    }
}

/**
 * The slider's track, shared with the audio player's position bar: the 4 --bg3 track, the --t2 fill to [frac], the
 * step ticks under it, the --t1 knob ([knob] its scale while held).
 */
internal fun androidx.compose.ui.graphics.drawscope.DrawScope.nTrack(frac: Float, knob: Float = 1f, ticks: Int? = null) {
    val k = DsWidgetDimens.Knob.toPx()
    val th = DsWidgetDimens.TrackH.toPx()
    val left = k / 2; val right = size.width - k / 2
    val cy = size.height / 2
    val r = CornerRadius(th / 2)
    drawRoundRect(DsColors.Bg3, Offset(left, cy - th / 2), Size(right - left, th), r)
    drawRoundRect(DsColors.T2, Offset(left, cy - th / 2), Size((right - left) * frac, th), r)
    if (ticks != null) for (i in 0..ticks) {
        val x = left + (right - left) * i / ticks
        drawRect(DsColors.Line2, Offset(x - DsWidgetDimens.SliderTickW.toPx() / 2, cy + th / 2 + DsDimens.S05.toPx()), Size(DsWidgetDimens.SliderTickW.toPx(), DsWidgetDimens.SliderTickH.toPx()))
    }
    drawCircle(DsColors.T1, k / 2 * knob, Offset(left + (right - left) * frac, cy))
}

private fun boundTextNoCompose(c: JsonObject, ctx: BindCtx) = NativeBind.evalText(c["label"], ctx)

private fun Modifier.pointerTaps(onTap: (Float, Float) -> Unit): Modifier =
    pointerInput(Unit) { detectTapGestures { onTap(it.x, size.width.toFloat()) } }

private fun Modifier.pointerDrags(onStart: () -> Unit, onMove: (Float, Float) -> Unit, onEnd: () -> Unit): Modifier =
    pointerInput("drag") {
        detectHorizontalDragGestures(
            onDragStart = { onStart(); onMove(it.x, size.width.toFloat()) },
            onDragEnd = onEnd,
            onDragCancel = onEnd,
        ) { change, _ -> onMove(change.position.x, size.width.toFloat()) }
    }

// ─── switch ───

@Composable
internal fun NSwitchField(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val f = rememberField(c) { v -> checkValue(c, "switch", v) }
    val on = bound(f, ctx) { NativeBind.truthy(f.value(ctx)) }
    val label = boundText(c["label"], ctx)
    val desc = boundText(c["description"], ctx)
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    val status = f.save.status.value
    Column(modifier.fillMaxWidth()) {
        val src = remember { MutableInteractionSource() }
        Row(
            Modifier.fillMaxWidth().heightIn(min = if (LocalNativePhone.current) DsDimens.Touch else DsDimens.HCtl)
                .focusRequester(f.focus)
                .toggleable(on, src, null, !disabled, Role.Switch) { f.set(JsonPrimitive(it)) }
                .semantics { contentDescription = label },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S3),
        ) {
            Column(Modifier.weight(1f)) {
                Text(label, style = DsWidgetType.Text, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (desc.isNotEmpty()) Text(desc, style = DsWidgetType.MetricLabel, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            saveWords(status)?.let { Text(it, style = DsWidgetType.Meta) }
            DsSwitch(on, null, label, enabled = !disabled)
        }
        f.error.value?.let { DsFieldError(it) }
        if (status is SaveStatus.Failed) DsFieldError(saveFailedWords(status.reason), actionLabel = NativeWords.RETRY, onAction = { f.save.retry() })
    }
}

// ─── stepper ───

@Composable
internal fun NStepper(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val f = rememberField(c) { v -> checkValue(c, "stepper", v) }
    val lo = c.n("min")
    val hi = c.n("max")
    val step = c.n("step")?.takeIf { it > 0 } ?: 1.0
    val v = bound(f, ctx) { NativeBind.toNumber(f.value(ctx)) }
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    fun put(x: Double) {
        val y = x.let { if (lo != null) maxOf(lo, it) else it }.let { if (hi != null) minOf(hi, it) else it }
        f.set(if (y == kotlin.math.floor(y)) JsonPrimitive(y.toLong()) else JsonPrimitive(y))
    }
    NFieldFrame(c, ctx, f, modifier) { _ ->
        Row(
            Modifier.dsFieldBox(LocalNativePhone.current, f.error.value != null)
                .focusRequester(f.focus).padding(horizontal = DsDimens.S1),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
        ) {
            DsIconButton("minus", NativeWords.LESS, { put((v ?: lo ?: 0.0) - step) }, row = true, enabled = !disabled && (lo == null || (v ?: lo) > lo))
            Text(v?.let { WidgetFormat.toText(JsonPrimitive(it)) } ?: "–", style = DsWidgetType.Mono13, modifier = Modifier.widthIn(min = DsDimens.S8), textAlign = androidx.compose.ui.text.style.TextAlign.Center)
            DsIconButton("plus", NativeWords.MORE, { put((v ?: lo ?: 0.0) + step) }, row = true, enabled = !disabled && (hi == null || (v ?: lo ?: 0.0) < hi))
        }
    }
}

// ─── rating ───

/** A five-point star in a square of [s] px. */
private fun starPath(s: Float, at: Offset = Offset.Zero): Path = Path().apply {
    val cx = at.x + s / 2; val cy = at.y + s / 2 + s * .03f
    val ro = s * .48f; val ri = ro * .45f
    for (i in 0 until 10) {
        val r = if (i % 2 == 0) ro else ri
        val a = Math.toRadians(-90.0 + i * 36.0)
        val x = cx + (r * kotlin.math.cos(a)).toFloat(); val y = cy + (r * kotlin.math.sin(a)).toFloat()
        if (i == 0) moveTo(x, y) else lineTo(x, y)
    }
    close()
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun NRating(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val f = rememberField(c) { v -> checkValue(c, "rating", v) }
    val max = (c.n("max")?.toInt() ?: 5).coerceIn(3, 10)
    val v = bound(f, ctx) { NativeBind.toNumber(f.value(ctx))?.toInt() ?: 0 }
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    val phone = LocalNativePhone.current
    NFieldFrame(c, ctx, f, modifier) { _ ->
        // On a narrow touch screen the stars wrap rather than shrink below 44 to touch.
        FlowRow(Modifier.focusRequester(f.focus), horizontalArrangement = Arrangement.spacedBy(if (phone) 0.dp else DsWidgetDimens.StarGap)) {
            for (i in 1..max) {
                val src = remember { MutableInteractionSource() }
                Box(
                    Modifier.size(if (phone) DsDimens.Touch else DsWidgetDimens.Star + DsWidgetDimens.StarGap)
                        .clickable(src, null, enabled = !disabled, role = Role.RadioButton, onClickLabel = "$i of $max") { f.set(JsonPrimitive(if (v == i && c.b("required") != true) 0 else i)) },
                    contentAlignment = Alignment.Center,
                ) {
                    Canvas(Modifier.size(DsWidgetDimens.Star)) {
                        val p = starPath(size.width)
                        if (i <= v) drawPath(p, DsColors.T1) else drawPath(p, DsColors.Line2, style = Stroke(DsDimens.Drawn.toPx(), join = androidx.compose.ui.graphics.StrokeJoin.Round))
                    }
                }
            }
        }
    }
}

// ─── colour ───

private val DEFAULT_COLOURS = (1..8).map { "series-$it" } + listOf("t1", "t2", "t3")

/** The colour component's swatch: 24 square, radius 6, the chosen one ringed 2 --t1; the draw pad's colours too. */
@Composable
internal fun NSwatch(col: Color, on: Boolean, label: String, enabled: Boolean, onClick: () -> Unit) {
    val src = remember { MutableInteractionSource() }
    Box(
        Modifier.size(DsWidgetDimens.Swatch + DsWidgetDimens.SwatchRing * 2)
            .border(DsWidgetDimens.SwatchRing, if (on) DsColors.T1 else Color.Transparent, androidx.compose.foundation.shape.RoundedCornerShape(DsDimens.RPill + DsWidgetDimens.SwatchRing))
            .padding(DsWidgetDimens.SwatchRing + DsDimens.S05)
            .background(col, DsWidgetDimens.ShapeSwatch)
            .clickable(src, null, enabled = enabled, role = Role.RadioButton, onClickLabel = label, onClick = onClick)
            .semantics { contentDescription = label },
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun NColor(c: JsonObject, ctx: BindCtx, modifier: Modifier = Modifier) {
    val f = rememberField(c) { v -> checkValue(c, "color", v) }
    val offered = c.a("colors")?.mapNotNull { it.str() } ?: DEFAULT_COLOURS
    val v = bound(f, ctx) { f.value(ctx).str().orEmpty() }
    var other by remember(f) { mutableStateOf(false) }
    // What is typed stays while it is typed, whatever another device keeps meanwhile; else the store's.
    val stored = if (v.startsWith("#")) v else ""
    var hex by remember(f) { mutableStateOf(stored) }
    var typing by remember(f) { mutableStateOf(false) }
    LaunchedEffect(f, stored) { if (!typing) hex = stored }
    val keepHex = { if (typing && parseColor(hex) != null && hex.startsWith("#")) { typing = false; f.set(JsonPrimitive(hex.lowercase())) } }
    val disabled = c.containsKey("disabled") && boundCond(c["disabled"], ctx)
    NFieldFrame(c, ctx, f, modifier) { _ ->
        Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            FlowRow(Modifier.focusRequester(f.focus), horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                for (name in offered) {
                    val col = parseColor(name) ?: continue
                    NSwatch(col, name.equals(v, ignoreCase = true), name, !disabled) { other = false; typing = false; f.set(JsonPrimitive(name)) }
                }
                if (c.b("other") == true) DsTogglePill(NativeWords.OTHER, other || v.startsWith("#"), { other = !other }, enabled = !disabled, touch = LocalNativePhone.current)
            }
            if (c.b("other") == true && (other || v.startsWith("#"))) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                    parseColor(hex)?.let { Box(Modifier.size(DsWidgetDimens.Swatch).background(it, DsWidgetDimens.ShapeSwatch)) }
                    DsSmallField(hex, { t -> hex = t.take(7); typing = true }, Modifier.width(HexW), placeholder = "#rrggbb", mono = true, enabled = !disabled, touch = LocalNativePhone.current,
                        error = if (hex.isNotEmpty() && parseColor(hex) == null) NativeWords.PATTERN else null,
                        keyboard = KeyboardOptions(imeAction = ImeAction.Done),
                        actions = KeyboardActions(onDone = { keepHex() }),
                        onFocus = { if (!it) keepHex() })
                }
            }
        }
    }
}

// ─── Its own sizes ───

private val SideLabelW = 120.dp
private val HourW = 52.dp
private val HexW = 120.dp
