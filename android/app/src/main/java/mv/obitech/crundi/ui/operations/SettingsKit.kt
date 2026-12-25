package mv.obitech.crundi.ui.operations

import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.ui.ds.dsFormCancel
import mv.obitech.crundi.ui.ds.DsLeaveAsk
import mv.obitech.crundi.ui.ds.DsLeave
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskButtons
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsDialog
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsFailed
import mv.obitech.crundi.ui.ds.DsFieldLabel
import mv.obitech.crundi.ui.ds.DsFieldNote
import mv.obitech.crundi.ui.ds.DsListCard
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsOption
import mv.obitech.crundi.ui.ds.DsPage
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsPageWidth
import mv.obitech.crundi.ui.ds.DsSecretField
import mv.obitech.crundi.ui.ds.DsSectionHead
import mv.obitech.crundi.ui.ds.DsSelect
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.ds.dsFocusRing
import mv.obitech.crundi.ui.shell.LocalHost
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/*
 * What every Settings page is made of (docs/design-system.md, Patterns, Settings; build spec 7c, 2.1; the web's
 * CrundiSettings.kit): the frame with its bar and the last action's word, a part of a page, its words and links, the
 * questions and the forms. Nothing here moves by itself.
 */

/** Where a page stands: beside the list ([onBack] null: nothing to go back to) or over it. [open] goes to another page of Settings. */
@Immutable
class SettingsPane(val onBack: (() -> Unit)?, val open: (SettingsPage) -> Unit)

/** Null outside Settings' own columns: a page opened by its route on the phone, which goes back by the navigator. */
val LocalSettingsPane = staticCompositionLocalOf<SettingsPane?> { null }

/**
 * Asks before what is not saved is left. The page says there is some ([SettingsUnsaved]); its Back, and the list beside
 * it, go through [leave].
 */
@Stable
class SettingsGuard {
    internal var words by mutableStateOf<String?>(null)
    internal var going by mutableStateOf<(() -> Unit)?>(null)
    fun leave(go: () -> Unit) { if (words == null) go() else going = go }
}

val LocalSettingsGuard = staticCompositionLocalOf<SettingsGuard?> { null }

/** Gives [content] the guard already round it, or one of its own, and asks for it. */
@Composable
fun SettingsGuarded(content: @Composable (SettingsGuard) -> Unit) {
    LocalSettingsGuard.current?.let { content(it); return }
    val guard = remember { SettingsGuard() }
    CompositionLocalProvider(LocalSettingsGuard provides guard) { content(guard) }
    guard.going?.let { go ->
        DsAsk(guard.words?.let { DsLeaveAsk.copy(body = it) } ?: DsLeaveAsk, { guard.going = null; guard.words = null; go() }, { guard.going = null })
    }
}

/** Leaving with something not saved, in the one wording of every tab (ruling 28). */
@Composable
fun LeaveAsk(onLeave: () -> Unit, onStay: () -> Unit) = DsAsk(DsLeaveAsk, onLeave, onStay)

/** While [on], leaving this page asks first, with [words]. */
@Composable
fun SettingsUnsaved(on: Boolean, words: String = DsLeaveAsk.body.orEmpty()) {
    val guard = LocalSettingsGuard.current ?: return
    DisposableEffect(guard, on, words) {
        guard.words = words.takeIf { on }
        onDispose { guard.words = null }
    }
}

/**
 * A page of Settings: its bar, the last action's word and [body]. The bar has Back and the page's name; beside the list
 * the list says the name, so the bar is there only for [actions], or [up] (a step further in: a skill, a file) with
 * Back and [title]. What was done is a toast and goes; what failed stays as a line under the bar until it is closed.
 */
@Composable
fun SettingsPageFrame(
    page: SettingsPage, note: Actions.Note? = null, onCloseNote: () -> Unit = {}, onBack: () -> Unit = {},
    actions: (@Composable RowScope.() -> Unit)? = null, title: String = page.title, up: Boolean = false, body: @Composable () -> Unit,
) = DsTheme {
    val pane = LocalSettingsPane.current
    val leave = if (up || pane == null) onBack else pane.onBack
    val ctx = LocalContext.current
    LaunchedEffect(note) { if (note != null && !note.error) { Toast.makeText(ctx.applicationContext, note.text, Toast.LENGTH_SHORT).show(); onCloseNote() } }
    SettingsGuarded { guard ->
        val back = leave?.let { { guard.leave(it) } }
        // Beside the list there is no Back of the page's own: Android's Back asks too, then goes on to what is behind it.
        val behind = LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher
        var gone by remember { mutableStateOf(false) }
        BackHandler(guard.words != null && !gone) { if (back != null) back() else guard.leave { gone = true } }
        LaunchedEffect(gone) { if (gone) { gone = false; behind?.onBackPressed() } }
        Column(Modifier.fillMaxSize().background(DsColors.Bg0)) {
            // A step further in beside the list: the way to it, and no Back (ruling 31).
            if (up && back != null) OpenedBar(page.title, title, back, actions = actions)
            else if (back != null || actions != null) DsPageBar(
                title, onBack = back, actions = actions,
                left = if (back == null) { { Text(title, style = DsType.Label) } } else null,
            )
            if (note != null && note.error) DsAlertLine(note.text, onCloseNote, Modifier.padding(horizontal = DsDimens.S3, vertical = DsDimens.S2))
            Box(Modifier.weight(1f).fillMaxWidth()) { body() }
        }
    }
}

/** The page's column: 720 at most, its parts 24 apart; [foot] is its Save. */
@Composable
fun SettingsColumn(foot: (@Composable () -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) = DsPage(width = DsPageWidth.Form, foot = foot, content = content)

/** Why [things] did not load, in the one form of every tab (ruling 33): "Could not load the sessions: no answer". */
fun notLoaded(things: String, why: String): String = mv.obitech.crundi.ui.ds.dsCouldNotLoad(things, why)

/**
 * A first load that failed, in the one form of every tab (ruling 33): the red alert that names [things] ("the services", "homepool")
 * with Retry; a route the server does not have is no fault, and is said as nothing here. [fill] off: among the parts of a page, which has its own margins.
 */
@Composable
fun NotLoaded(things: String, why: String, icon: String?, onRetry: (() -> Unit)?, modifier: Modifier = Modifier, fill: Boolean = true) =
    if (why == ErrorWords.NOT_SUPPORTED) DsEmpty("This server does not support ${things.removePrefix("the ")}", modifier, icon = icon, body = "Update the server to use it.", fill = fill)
    else if (fill) DsFailed(notLoaded(things, why), onRetry, modifier)
    else DsAlertLine(DsAlertTone.Bad, notLoaded(things, why), modifier.fillMaxWidth(), actionLabel = if (onRetry != null) "Retry" else null, onAction = onRetry)

/** What did not load, as wide as the page's column. */
@Composable
fun SettingsFailed(text: String, onRetry: (() -> Unit)?) = Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) { DsFailed(text, onRetry, Modifier.widthIn(max = DsPageWidth.Form.max)) }

/** What a page shows while its answer comes, and when [things] do not (an older server says so). */
@Composable
fun <T> SettingsLoaded(load: Load<T>, things: String, onRetry: (() -> Unit)?, icon: String? = null, ready: @Composable (T) -> Unit) = when (load) {
    Load.Loading -> DsLoading()
    is Load.Failed -> Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.TopCenter) { NotLoaded(things, load.message, icon, onRetry, Modifier.widthIn(max = DsPageWidth.Form.max)) }
    is Load.Ready -> ready(load.value)
}

/** A part of a page: its name when the page has more than one, what it holds, and a line of words under it. */
@Composable
fun SettingsPart(title: String? = null, note: String? = null, modifier: Modifier = Modifier, count: String? = null, end: (@Composable RowScope.() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit) =
    Column(modifier.fillMaxWidth()) {
        if (title != null) DsSectionHead(title, count = count, end = end)
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            content()
            if (!note.isNullOrEmpty()) SettingsWords(note)
        }
    }

/** Setting rows in one card. */
@Composable
fun SettingsCard(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) = DsListCard(null, modifier.fillMaxWidth(), content = content)

/** Words under a card, or between two. */
@Composable
fun SettingsWords(text: String, modifier: Modifier = Modifier, tone: DsAlertTone = DsAlertTone.Info) = Text(
    text, style = DsType.Desc.copy(color = when (tone) { DsAlertTone.Bad -> DsColors.Bad; DsAlertTone.Warn -> DsColors.Warn; else -> DsColors.T2 }), modifier = modifier,
)

/** Buttons in a row, going on to the next where they do not fit. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsButtons(modifier: Modifier = Modifier, content: @Composable () -> Unit) =
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) { content() }

/** An address outside the server, opened in the phone's browser: words in the accent, as the web's link. */
@Composable
fun SettingsLink(text: String, url: String, modifier: Modifier = Modifier, onOpen: (String) -> Unit = LocalHost.current::openExternal) {
    val src = remember { MutableInteractionSource() }
    val focused by src.collectIsFocusedAsState()
    Text(
        text, style = DsType.Control.copy(color = DsColors.Accent),
        modifier = modifier.dsFocusRing(focused, DsDimens.ShapeCtl).clickable(interactionSource = src, indication = null, role = Role.Button) { onOpen(url) }.padding(vertical = DsDimens.S1),
    )
}

/** A field's keyboard for a name, an address or a key: no capitals and no corrections. */
val PlainKeys = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false)

/** A question and what Yes does. */
@Immutable
data class SettingsQuestion(val spec: DsAskSpec, val icon: String? = null, val onYes: () -> Unit)

fun question(title: String, body: String, confirm: String, danger: Boolean = false, note: String = "", icon: String? = null, onYes: () -> Unit) =
    SettingsQuestion(DsAskSpec(title, body, note = note, confirm = confirm, danger = danger), icon, onYes)

/** The question on screen, if there is one; answered or left, [onGone]. */
@Composable
fun SettingsAsk(q: SettingsQuestion?, onGone: () -> Unit) {
    if (q == null) return
    DsAsk(q.spec, { onGone(); q.onYes() }, onGone, icon = q.icon)
}

/**
 * What a form sends (ruling 34): the form stays, [busy], until the server has answered; refused, it keeps every word
 * and says why ([error]). Only a yes closes it.
 */
@Stable
class FormSend(private val scope: CoroutineScope) {
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)

    /** Sends with [send], which throws when it was refused; [done] (close the form) comes after a yes. */
    fun go(done: () -> Unit = {}, send: suspend () -> Unit) {
        if (busy) return
        busy = true; error = null
        scope.launch {
            try { send(); done() } catch (e: CancellationException) { throw e } catch (e: Exception) { error = errorOrUnsupported(e) } finally { busy = false }
        }
    }
}

@Composable
fun rememberFormSend(): FormSend { val scope = rememberCoroutineScope(); return remember(scope) { FormSend(scope) } }

/**
 * A form over the page (the web's CrundiDS.form): its fields, why it was refused, and Cancel with [ok]. It stays while
 * [busy] and when it failed ([error]). [typed]: a longer form has words in it, and asks before Back or a touch outside
 * throws them away; Cancel says what it does and does not ask.
 */
@Composable
fun SettingsForm(
    title: String, ok: String, onOk: () -> Unit, onCancel: () -> Unit, busy: Boolean = false, error: String? = null, enabled: Boolean = true,
    intro: String? = null, cancel: String = "Cancel", okIcon: String? = null, changes: DsLeave? = null, content: @Composable ColumnScope.() -> Unit,
) {
    FormDialog(title, onCancel, busy, changes = changes) { leave -> SettingsFormBody(ok, onOk, leave, busy, error, enabled, intro, cancel, okIcon, content) }
}

/** The dialog round a form: Back and a touch outside wait while it is [busy], and ask first when
 * enough of it was changed ([changes], or what the form says itself with DsFormLeave). [content] gets what its Cancel does. */
@Composable
fun FormDialog(title: String, onCancel: () -> Unit, busy: Boolean, description: String? = null, changes: DsLeave? = null, content: @Composable ColumnScope.(leave: () -> Unit) -> Unit) {
    val leave = { if (!busy) onCancel() }
    DsDialog(leave, title, description = description, closeButton = false, leave = changes) { content(dsFormCancel(leave)) }
}

/** The form's inside (also what pictures draw). */
@Composable
fun SettingsFormBody(
    ok: String, onOk: () -> Unit, onCancel: () -> Unit, busy: Boolean = false, error: String? = null, enabled: Boolean = true, intro: String? = null,
    cancel: String = "Cancel", okIcon: String? = null, content: @Composable ColumnScope.() -> Unit,
) = Column(Modifier.fillMaxWidth().padding(horizontal = DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S3)) {
    if (error != null) DsAlertLine(DsAlertTone.Bad, error, icon = "alert-circle")
    if (intro != null) Text(intro, style = DsType.Desc)
    content()
    DsAskButtons(ok, onOk, onCancel, busy = busy, enabled = enabled, icon = okIcon, cancel = cancel)
}

/** One field of a form: its name, the field, a line under it when the name does not say enough, and what is wrong with it (in the line's place: UAT 7c, part 1 line 7). */
@Composable
fun SettingsField(label: String, desc: String? = null, error: String? = null, field: @Composable () -> Unit) = Column(Modifier.fillMaxWidth()) {
    DsFieldLabel(label)
    field()
    if (desc != null && error == null) Text(desc, style = DsType.Meta, modifier = Modifier.padding(top = DsDimens.S1))
    if (error != null) Text(error, style = DsType.Meta.copy(color = DsColors.Bad), modifier = Modifier.padding(top = DsDimens.S1).semantics { liveRegion = LiveRegionMode.Assertive })
}

/** A form's one-line field, at the select's height beside it: 32, and 40 on the phone. [digits]: only a number of so many is typed. */
@Composable
fun FormInput(value: String, onChange: (String) -> Unit, modifier: Modifier = Modifier.fillMaxWidth(), placeholder: String = "", error: String? = null, enabled: Boolean = true, digits: Int = 0) = DsSmallField(
    value, { onChange(if (digits > 0) it.filter(Char::isDigit).take(digits) else it) }, modifier, placeholder = placeholder, error = error, enabled = enabled, height = dsFieldHeight(),
    keyboard = if (digits > 0) KeyboardOptions(keyboardType = KeyboardType.Number) else KeyboardOptions.Default,
)

/** A setting that is typed: its field beside the words, or under them ([stack]). [secret]: hidden, with its eye. */
@Composable
fun SettingsTextRow(
    label: String, value: String, onChange: (String) -> Unit, desc: String? = null, placeholder: String = "", stack: Boolean = false, secret: Boolean = false, error: String? = null, enabled: Boolean = true,
) = DsSettingRow(label, desc = desc, stack = stack, error = error, enabled = enabled) {
    if (secret) DsSecretField(value, onChange, Modifier.fillMaxWidth(), passphrase = true, eye = true, placeholder = placeholder)
    // A placeholder in words is not a value: it is in Geist.
    else DsSmallField(value, onChange, Modifier.fillMaxWidth(), placeholder = placeholder, mono = value.isNotEmpty() || ' ' !in placeholder, height = dsFieldHeight(), keyboard = PlainKeys)
}

/** A setting that is a number, with its unit in the field, at its end. [decimal]: money. [placeholder]: what empty means ("No limit"). */
@Composable
fun SettingsNumberRow(label: String, value: String, onChange: (String) -> Unit, unit: String, desc: String? = null, error: String? = null, enabled: Boolean = true, decimal: Boolean = false, placeholder: String = "", onFocus: (Boolean) -> Unit = {}, onDone: (() -> Unit)? = null) =
    DsSettingRow(label, desc = desc, error = error, enabled = enabled) {
        DsSmallField(
            value, { t -> onChange(t.filter { it.isDigit() || (decimal && it == '.') }.take(8)) }, Modifier.fillMaxWidth(), placeholder = placeholder, mono = value.isNotEmpty() || ' ' !in placeholder, height = dsFieldHeight(),
            keyboard = KeyboardOptions(keyboardType = if (decimal) KeyboardType.Decimal else KeyboardType.Number, imeAction = if (onDone != null) ImeAction.Done else ImeAction.Default),
            actions = KeyboardActions(onDone = onDone?.let { d -> { d() } }), onFocus = onFocus,
            trailing = if (unit.isEmpty()) null else { { DsFieldNote(unit) } },
        )
    }

/** A setting that is one of a few: a select, its [options] value to words. [inset]: it belongs to the switch above it. */
@Composable
fun SettingsPickRow(label: String, value: String, options: List<Pair<String, String>>, onPick: (String) -> Unit, desc: String? = null, enabled: Boolean = true, inset: Boolean = false, error: String? = null) =
    DsSettingRow(label, desc = desc, enabled = enabled, inset = inset, error = error) {
        DsSelect(value, options.map { (v, t) -> DsOption(v, t) }, { if (it != value) onPick(it) }, Modifier.fillMaxWidth(), label = label, enabled = enabled, height = dsFieldHeight())
    }

/**
 * A text typed over the server's: what the server says next takes its place only while nothing of one's own is in it,
 * so words typed while it loads, or while a save runs, stay. [server] null: what it says is not known (now), and
 * nothing is taken from that. [of]: whose text it is (a project), when the page can turn to another's: each has its own.
 */
@Composable
fun rememberTyped(server: String?, of: String? = null): MutableState<String> {
    val text = rememberSaveable(of) { mutableStateOf(server.orEmpty()) }
    var base by rememberSaveable(of) { mutableStateOf(server.orEmpty()) }
    if (server != null && base != server) { if (text.value == base) text.value = server; base = server }
    return text
}

/** [list] with [now] in its place when it is not one of them: a value set elsewhere stays chosen. */
fun <T : Comparable<T>> withNow(list: List<T>, now: T): List<T> = if (now in list) list else (list + now).sorted()

/** Moments in words that stay true while the page stands (the web's kit.at and kit.day). */
object SettingsWhen {
    /** An ISO moment ("2026-12-20T09:12:00Z", with or without its zone) as [at] and [day] take it; 0 when it is none. */
    fun ms(iso: String?): Long = mv.obitech.crundi.api.model.timeMs(iso?.takeIf { it.isNotEmpty() }?.let { kotlinx.serialization.json.JsonPrimitive(it) })

    private val CLOCK = DateTimeFormatter.ofPattern("HH:mm", Locale.ENGLISH)
    private val DAY = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)
    private val DAY_YEAR = DateTimeFormatter.ofPattern("d MMM yyyy", Locale.ENGLISH)

    /** "14:02" today, else "21 Dec, 14:02"; "" for no time. */
    fun at(ms: Long, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): String {
        if (ms <= 0) return ""
        val t = Instant.ofEpochMilli(ms).atZone(zone)
        return if (t.toLocalDate() == Instant.ofEpochMilli(now).atZone(zone).toLocalDate()) CLOCK.format(t) else day(ms, now, zone) + ", " + CLOCK.format(t)
    }

    fun day(ms: Long, now: Long = System.currentTimeMillis(), zone: ZoneId = ZoneId.systemDefault()): String {
        if (ms <= 0) return ""
        val t = Instant.ofEpochMilli(ms).atZone(zone)
        return (if (t.year == Instant.ofEpochMilli(now).atZone(zone).year) DAY else DAY_YEAR).format(t)
    }
}

/** A short word at the foot of the screen, over whatever is there. */
@Composable
fun rememberToast(): (String) -> Unit {
    val ctx = LocalContext.current.applicationContext
    return remember(ctx) { { text -> Toast.makeText(ctx, text, Toast.LENGTH_SHORT).show() } }
}

