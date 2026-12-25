package mv.obitech.crundi.ui.chats

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import java.util.Locale
import mv.obitech.crundi.api.ChatsApi
import mv.obitech.crundi.api.model.ChatContext
import mv.obitech.crundi.api.model.ChatModel
import mv.obitech.crundi.api.model.ChatSettingChange
import mv.obitech.crundi.api.model.ChatState
import mv.obitech.crundi.ui.ds.DsFoot
import mv.obitech.crundi.ui.ds.DsBottomSheet
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsContext
import mv.obitech.crundi.ui.ds.DsFieldError
import mv.obitech.crundi.ui.ds.DsMenu
import mv.obitech.crundi.ui.ds.DsMenuItem
import mv.obitech.crundi.ui.ds.DsMenuPanel
import mv.obitech.crundi.ui.ds.DsMenuSeparator
import mv.obitech.crundi.ui.ds.DsMenuValue
import mv.obitech.crundi.ui.ds.DsPopover
import mv.obitech.crundi.ui.ds.DsPopoverPanel
import mv.obitech.crundi.ui.ds.DsSheetNote
import mv.obitech.crundi.ui.ds.DsSheetRow
import mv.obitech.crundi.ui.ds.DsSheetSeparator
import mv.obitech.crundi.ui.ds.DsSheetSurface
import mv.obitech.crundi.ui.ds.DsWhenField
import mv.obitech.crundi.ui.ds.DsWhenKind
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * The composer's menus (build spec 3, 3.4 to 3.6): the permission mode, the
 * model with its Effort, Ultracode and Auto-compact, and Send later. A menu
 * by its pill on a wider screen (DsMenu), a sheet on a phone (DsBottomSheet),
 * the same items either way. Each choice is sent at once, also while the
 * chat works; the menu closes.
 */

// ─── Words ────────────────────────────────────────────────────────────────

/** The model menu's words (3.6, O6, D12, D13). */
object ModelWords {
    /** Before the server lists the plan's models: today's choices, without descriptions (Fable only when the chat runs it). */
    val OLD = listOf(ChatModel("opus", name = "Opus"), ChatModel("sonnet", name = "Sonnet"), ChatModel("haiku", name = "Haiku"))

    /**
     * The menu's models: the server's, else today's (and Fable when the chat is on it). Fable is always
     * the first row (issue 12), whichever model is the default or the chat's; the rest keep their order.
     */
    fun list(models: List<ChatModel>?, model: String, modelId: String): List<ChatModel> {
        if (!models.isNullOrEmpty()) return models.sortedBy { if (isFable(it)) 0 else 1 }
        val fable = (model + " " + modelId).contains("fable", ignoreCase = true)
        return if (fable) listOf(ChatModel("fable", name = "Fable")) + OLD else OLD
    }

    private fun isFable(m: ChatModel) = m.id.contains("fable", ignoreCase = true) || m.full.contains("fable", ignoreCase = true) || m.name.startsWith("Fable", ignoreCase = true)

    /** The model the chat is on, matched by its full id (or the alias it was given), never by a part of a name. */
    fun current(list: List<ChatModel>, model: String, modelId: String): ChatModel? =
        list.firstOrNull { modelId.isNotEmpty() && it.full == modelId }
            ?: list.firstOrNull { model.isNotEmpty() && (it.id == model || it.full == model) }

    /** "claude-opus-5-5" → "Opus 5.5", "claude-haiku-4-5-20251001" → "Haiku 4.5", "opus" → "Opus". */
    fun pretty(id: String): String {
        val parts = id.trim().removePrefix("claude-").split('-').filter { it.isNotEmpty() }
        if (parts.isEmpty()) return id
        val family = parts[0].replaceFirstChar { it.titlecase(Locale.ROOT) }
        val version = parts.drop(1).takeWhile { it.length <= 2 && it.all(Char::isDigit) }
        return if (version.isEmpty()) family else family + " " + version.joinToString(".")
    }

    /** The pill's name: the listed model's, else the chat's own model made readable. */
    fun name(model: String, modelId: String, models: List<ChatModel>?): String {
        val all = list(models, model, modelId)
        return current(all, model, modelId)?.name?.ifEmpty { null } ?: when {
            modelId.isNotEmpty() -> pretty(modelId)
            model.isNotEmpty() -> if (model.contains(' ')) model else pretty(model)
            else -> ""
        }
    }

    /** The family alone ("Opus"), the pill under 367. */
    fun family(name: String): String = name.substringBefore(' ')

    fun effort(level: String): String = when (level) {
        "low" -> "Low"
        "medium" -> "Medium"
        "high" -> "High"
        "xhigh" -> "Extra high"
        "max" -> "Max"
        else -> level.replaceFirstChar { it.titlecase(Locale.ROOT) }
    }

    /** "Opus 5.5, high effort, Ultracode on": the pill's title. */
    fun title(name: String, effort: String, ultracode: Boolean): String =
        name + (if (effort.isNotEmpty()) ", " + effort(effort).lowercase(Locale.ROOT) + " effort" else "") + if (ultracode) ", Ultracode on" else ""

    /** The menu's description: "Now: Fable 5.2, high effort" (", Ultracode on"). */
    fun now(name: String, effort: String, ultracode: Boolean): String = "Now: " + title(name.ifEmpty { "the default model" }, effort, ultracode)

    /** "Auto", "400k", "1M": the chat's auto-compact choice ("" is the default for new chats, [fallback]). */
    fun autocompact(value: String, fallback: String = ""): String {
        val v = value.ifEmpty { fallback }
        val n = v.toLongOrNull()
        return if (n != null && n > 0) DsContext.size(n) else "Auto"
    }

    /** D13's sizes that fit the model's window (all of them when the window is not known). */
    fun sizes(window: Long): List<Long> = ChatsApi.AUTOCOMPACT_SIZES.filter { window <= 0 || it <= window }

    /**
     * The menu's closing line: what a change costs, said before it is made.
     * Only with something in the conversation; the effort's half only when
     * Claude Code no longer sends the effort per turn.
     */
    fun cost(context: ChatContext?, perTurnEffort: Boolean?): AnnotatedString? {
        val tokens = context?.tokens ?: 0
        if (tokens <= 0) return null
        return buildAnnotatedString {
            append("Changing the model re-reads the whole conversation once (")
            withStyle(DsType.Figures.toSpanStyle()) { append(DsContext.used(tokens)) }
            append(" tokens)")
            if (perTurnEffort == false) append(". Changing the effort re-reads it too")
        }
    }

    /** A row's description while the chat works: the choice is sent now and Claude Code takes it for the next request. */
    fun nextTurn(desc: String?, busy: Boolean): String? = if (!busy) desc else if (desc.isNullOrEmpty()) "From the next turn" else "$desc. From the next turn"
}

/**
 * The model menu's Auto-compact row on a server with "chat-autocompact-live"
 * (build spec 4, 3.5, D4): what Claude Code runs the chat with, read from
 * its context ("Auto" under the model's default, else the size of its
 * window), a pick sent at once with /autocompact, which makes it Claude
 * Code's setting for every chat and terminal of that model. An older server
 * keeps phase 3's row ("From the next start").
 */
object AutocompactWords {
    const val TURN_END = "From the end of this turn"
    const val OWNER = "Only the owner can change this"
    const val ENV = "Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW"
    const val NEXT_MESSAGE = "Compacts on the next message"
    const val NEXT_START = "From the next start"
    const val UNSUPPORTED = "This server does not support it"
    const val ENDED = "This chat has ended"

    /** The row's and its menu's description: "Claude Code's setting for every Opus 5.5 chat". */
    fun setting(model: String): String = if (model.isEmpty()) "Claude Code's setting for every chat of this model" else "Claude Code's setting for every $model chat"

    /** The sizes' closing line. */
    fun note(model: String): String =
        "Applies now, and becomes Claude Code's setting for every " + (if (model.isEmpty()) "chat and terminal of this model" else "$model chat and terminal")

    fun live(info: ComposerInfo): Boolean = info.has(ChatsApi.Caps.AUTOCOMPACT) && info.has(ChatsApi.Caps.AUTOCOMPACT_LIVE)

    /** Why the row cannot be used, or null: the server lacks it, a collaborator, the server's environment variable wins, the chat has ended (the web's acUnavailable, in its order). */
    fun unavailable(info: ComposerInfo): String? = when {
        !info.has(ChatsApi.Caps.AUTOCOMPACT) -> UNSUPPORTED
        !live(info) -> null
        !info.owner -> OWNER
        info.context?.source == "env" -> ENV
        info.ended -> ENDED
        else -> null
    }

    /**
     * What Claude Code runs the chat with: a pick held for the end of the
     * turn first, then "auto" under the model's default (or Claude Code's experiment), else the window's
     * size; "" while not known.
     */
    fun current(info: ComposerInfo): String {
        if (info.pendingAutocompact.isNotEmpty()) return info.pendingAutocompact
        val c = info.context ?: return ""
        return when {
            // Claude Code's "experiment" is Auto at a window its own experiment sets (2.8 item 9); the server says model-default for it.
            c.source == "model-default" || c.source == "experiment" -> "auto"
            c.max > 0 -> c.max.toString()
            else -> ""
        }
    }

    /** The row's value: "Auto", "300k", or null while not known. */
    fun value(info: ComposerInfo): String? = current(info).ifEmpty { null }?.let { ModelWords.autocompact(it) }

    /** The row's description: why it is unavailable, "From the end of this turn" while working or a pick waits, else Claude Code's setting. */
    fun description(info: ComposerInfo, model: String, busy: Boolean): String =
        unavailable(info) ?: if (busy || info.pendingAutocompact.isNotEmpty()) TURN_END else setting(model)

    /** D13's sizes not over the window, with the chat's own size put in its place when it is not one of them. */
    fun sizes(window: Long, current: String): List<Long> {
        val list = ModelWords.sizes(window)
        val n = current.toLongOrNull()?.takeIf { it > 0 } ?: return list
        return if (n in list) list else (list + n).sorted()
    }

    /** "Compacts on the next message" for a size whose point is already under the conversation (the point is the size less Claude Code's buffer); the current size is not a change and says nothing. */
    fun sizeNote(size: Long, context: ChatContext?): String? {
        val c = context ?: return null
        if (c.tokens <= 0) return null
        val buffer = if (c.max > 0 && c.compactAt in 1 until c.max) c.max - c.compactAt else 0L
        return if (c.tokens >= size - buffer) NEXT_MESSAGE else null
    }

    /**
     * The pick held for the end of the turn: the server's, else this
     * screen's own "turn-end" answer until the chat's next meta after the
     * turn (or its exit) moves its autocompactSeq.
     */
    fun pending(chat: ChatState, ui: ComposerUi): String = chat.pendingAutocompact.ifEmpty {
        if (ui.pendingAutocompact.isNotEmpty() && ui.pendingAutocompactSeq == chat.autocompactSeq) ui.pendingAutocompact else ""
    }

    /** A typed /autocompact held for the turn's end, until its meta (context and autocompact) comes or the chat exits; "" none. */
    fun held(chat: ChatState, ui: ComposerUi): String =
        if (ui.held.isNotEmpty() && ui.heldSeq == chat.autocompactSeq) ui.held else ""

    /** The notice after a pick: Claude Code's own reply when it applied, else when it will. */
    fun answered(r: ChatSettingChange): String = when (r.from) {
        "turn-end" -> "Auto-compact " + ModelWords.autocompact(r.value) + " from the end of this turn"
        "now" -> r.said.lineSequence().firstOrNull { it.isNotBlank() }?.trim() ?: ("Auto-compact " + ModelWords.autocompact(r.value))
        else -> "Auto-compact " + ModelWords.autocompact(r.value) + " from the next start"
    }
}

// ─── The menu or the sheet ────────────────────────────────────────────────

/** Inside a sheet (a phone) the items are sheet rows; in a menu, menu items. */
private val LocalInSheet = compositionLocalOf { false }

/**
 * A choice the composer opens: a menu by its control on a wider screen, a
 * sheet on a phone, with a [title], a one-line [description] and an
 * optional closing [note]. [inPlace] draws the panel where it stands
 * instead (the pictures).
 */
@Composable
internal fun ComposerChoice(
    expanded: Boolean,
    onDismiss: () -> Unit,
    title: String,
    description: String?,
    note: AnnotatedString? = null,
    alignEnd: Boolean = false,
    inPlace: Boolean = false,
    phone: Boolean = dsPhone(),
    content: @Composable ColumnScope.() -> Unit,
) {
    if (!expanded) return
    // The description is the sheet head's, straight under the title (F23).
    val sheetBody: @Composable ColumnScope.() -> Unit = {
        CompositionLocalProvider(LocalInSheet provides true) { content() }
        if (note != null) DsSheetNote(note)
    }
    when {
        phone && inPlace -> DsSheetSurface(title = title, description = description, content = sheetBody)
        phone -> DsBottomSheet(onDismiss = onDismiss, title = title, description = description, content = sheetBody)
        inPlace -> DsMenuPanel(title = title, description = description, note = note, content = content)
        else -> DsMenu(expanded = true, onDismiss = onDismiss, title = title, description = description, note = note, alignEnd = alignEnd, content = content)
    }
}

/**
 * One choice: a sheet row on a phone, a menu item elsewhere. [selected]
 * ticks it among its set (null: a row that does something); [checked] makes
 * it a switch; [value] sits at its end (mono for a time), with a [chevron]
 * where it opens a further choice; [unavailable] mutes it and its
 * description says why.
 */
@Composable
internal fun ChoiceItem(
    title: String,
    onClick: () -> Unit,
    description: String? = null,
    selected: Boolean? = null,
    checked: Boolean? = null,
    unavailable: Boolean = false,
    keycap: String? = null,
    value: String? = null,
    mono: Boolean = false,
    chevron: Boolean = false,
    icon: String? = null,
    tick: Boolean = true,
    /** The title is a figure (an auto-compact size): mono at the items' weight. */
    monoTitle: Boolean = false,
    /** The tick at the end, after the icon and the words (the permission modes, issue 2). */
    tickAtEnd: Boolean = false,
) {
    if (LocalInSheet.current) {
        DsSheetRow(
            icon, title, onClick, value = value, checked = checked, chevron = chevron, mono = mono,
            description = description, unavailable = unavailable, ticked = if (checked != null || !tick) null else (selected ?: false),
            tickSpace = checked != null && tick, monoTitle = monoTitle, tickAtEnd = tickAtEnd,
        )
    } else {
        DsMenuItem(
            title, onClick, description = description, selected = selected ?: if (checked == null && tick) false else null, checked = checked, tick = tick,
            keycap = if (checked == null && value == null && !chevron) keycap else null, unavailable = unavailable, icon = icon, monoTitle = monoTitle, tickAtEnd = tickAtEnd,
            trailing = if (checked == null && (value != null || chevron)) ({ DsMenuValue(value.orEmpty(), mono = mono, chevron = chevron) }) else null,
        )
    }
}

@Composable
private fun ChoiceSeparator() { if (LocalInSheet.current) DsSheetSeparator() else DsMenuSeparator() }

/** Keys 1 to [n] choose the item of that number while the menu is open (a keyboard). */
@Composable
private fun NumberKeys(n: Int, onKey: (Int) -> Unit, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.onPreviewKeyEvent { e ->
        if (e.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
        val i = NUMBER_KEYS.indexOf(e.key)
        if (i in 0 until n) { onKey(i); true } else false
    }, content = content)
}

private val NUMBER_KEYS = listOf(Key.One, Key.Two, Key.Three, Key.Four, Key.Five, Key.Six, Key.Seven, Key.Eight, Key.Nine)

// ─── Permission mode (3.4) ────────────────────────────────────────────────

/** "Use as default for new chats"'s icon (issue 2): the set's star. */
internal const val USE_AS_DEFAULT_ICON = "star"

/** Why "Use as default for new chats" cannot be chosen, or null. */
fun useAsDefaultUnavailable(info: ComposerInfo): String? = when {
    !info.has(ChatsApi.Caps.DEFAULTS) -> "This server does not support it"
    !info.owner -> "Only the owner can change this"
    else -> null
}

/**
 * The permission mode menu: "How Claude asks before it acts", the five
 * modes (keys 1 to 5), Bypass checks after a separator (key 6; unavailable
 * with the server's reason), and "Use as default for new chats", ticked
 * when this chat's mode is the stored default.
 */
@Composable
internal fun ModeMenu(expanded: Boolean, info: ComposerInfo, actions: ComposerActions, close: () -> Unit, inPlace: Boolean = false, phone: Boolean = dsPhone()) {
    val bypassWhy = bypassUnavailable(info.bypass, info.has(ChatsApi.Caps.LAUNCH_BYPASS))
    val choose: (PermMode) -> Unit = { m -> if (m.key != BYPASS_MODE.key || bypassWhy == null) { actions.permissionMode(m.key); close() } }
    ComposerChoice(expanded, close, "Permission mode", "How Claude asks before it acts", inPlace = inPlace, phone = phone) {
        NumberKeys(ALL_MODES.size, { choose(ALL_MODES[it]) }) {
            // Each mode with its icon, the pill's own (issue 2: reverses F4/F76), the tick at the end.
            for ((i, m) in PERM_MODES.withIndex()) ChoiceItem(m.name, { choose(m) }, description = m.desc, selected = info.mode == m.key, keycap = "${i + 1}", icon = m.icon, tickAtEnd = true)
            ChoiceSeparator()
            ChoiceItem(
                BYPASS_MODE.name, { choose(BYPASS_MODE) }, description = bypassWhy ?: BYPASS_MODE.desc,
                selected = info.mode == BYPASS_MODE.key, unavailable = bypassWhy != null, keycap = "6", icon = BYPASS_MODE.icon, tickAtEnd = true,
            )
            ChoiceSeparator()
            val why = useAsDefaultUnavailable(info)
            val stored = info.defaults?.permissionMode
            ChoiceItem(
                "Use as default for new chats", { if (why == null) { actions.useModeAsDefault(); close() } },
                // No claim about new chats until the stored default is known (F56).
                description = why ?: stored?.let { defaultModeWords(it) },
                selected = stored != null && stored.ifEmpty { null } == info.mode, unavailable = why != null, icon = USE_AS_DEFAULT_ICON, tickAtEnd = true,
            )
        }
    }
}

// ─── Model (3.6) ──────────────────────────────────────────────────────────

/**
 * The model menu: "Now: Opus 5.5, high effort", the plan's models (the
 * current one ticked), then Effort (its levels open in its place), Ultracode
 * (a switch) and Auto-compact (AutocompactWords: live through /autocompact,
 * or "From the next start" on an older server), and what a change costs. While the chat works each says "From the next turn".
 */
@Composable
internal fun ModelMenu(menu: ComposerMenu?, info: ComposerInfo, busy: Boolean, actions: ComposerActions, close: () -> Unit, inPlace: Boolean = false, phone: Boolean = dsPhone()) {
    val all = ModelWords.list(info.models, info.model, info.modelId)
    val cur = ModelWords.current(all, info.model, info.modelId)
    val name = ModelWords.name(info.model, info.modelId, info.models)
    val now = ModelWords.now(name, info.effort, info.ultracode)
    if (menu !in MODEL_MENUS) return
    // One sheet or menu for the three (F26/F43): Effort and Auto-compact open in the Model menu's place, each with
    // "‹ Model" first, as the web's backToModel. The same call keeps a phone's sheet up while its body changes.
    val live = AutocompactWords.live(info)
    val (title, description, note) = when (menu) {
        ComposerMenu.Effort -> Triple("Effort", ModelWords.nextTurn(now, busy), null)
        ComposerMenu.Autocompact -> if (live) Triple("Auto-compact", AutocompactWords.description(info, name, busy), AnnotatedString(AutocompactWords.note(name)))
            else Triple("Auto-compact", AutocompactWords.NEXT_START, null)
        else -> Triple("Model", now, ModelWords.cost(info.context, info.perTurnEffort))
    }
    ComposerChoice(true, close, title, description, note = note, inPlace = inPlace, phone = phone) {
        when (menu) {
            ComposerMenu.Effort -> {
                BackToModel(actions)
                val levels = cur?.efforts?.ifEmpty { null } ?: ChatsApi.EFFORTS
                for (e in levels) ChoiceItem(ModelWords.effort(e), { actions.chooseEffort(e); close() }, selected = info.effort == e)
            }
            ComposerMenu.Autocompact -> {
                BackToModel(actions)
                val window = cur?.window?.takeIf { it > 0 } ?: info.context?.window ?: 0L
                if (live) {
                    val picked = AutocompactWords.current(info)
                    // The size already in use is no change: the menu just closes (the web's setAutocompactLive).
                    val pick: (String) -> Unit = { v -> if (v != picked) actions.chooseAutocompact(v); close() }
                    ChoiceItem("Auto", { pick("auto") }, selected = picked == "auto")
                    for (n in AutocompactWords.sizes(window, picked)) ChoiceItem(
                        DsContext.size(n), { pick(n.toString()) },
                        description = if (picked == n.toString()) null else AutocompactWords.sizeNote(n, info.context), selected = picked == n.toString(), monoTitle = true,
                    )
                } else {
                    val chosen = info.autocompact.ifEmpty { info.defaults?.autocompact.orEmpty() }
                    ChoiceItem("Auto", { actions.chooseAutocompact("auto"); close() }, selected = chosen.isEmpty() || chosen == "auto")
                    for (n in ModelWords.sizes(window)) ChoiceItem(DsContext.size(n), { actions.chooseAutocompact(n.toString()); close() }, selected = chosen == n.toString(), monoTitle = true)
                }
            }
            else -> {
                for (m in all) ChoiceItem(
                    m.name.ifEmpty { ModelWords.pretty(m.id) }, { actions.chooseModel(m.id); close() },
                    description = ModelWords.nextTurn(m.description.ifEmpty { null }, busy), selected = cur != null && m.id == cur.id,
                )
                ChoiceSeparator()
                val effortOk = info.has(ChatsApi.Caps.EFFORT)
                ChoiceItem(
                    "Effort", { if (effortOk) actions.composerMenu(ComposerMenu.Effort) },
                    description = if (!effortOk) "This server does not support it" else ModelWords.nextTurn(null, busy),
                    value = if (info.effort.isNotEmpty()) ModelWords.effort(info.effort) else null, chevron = effortOk, unavailable = !effortOk,
                )
                val ultraWhy = when {
                    !info.has(ChatsApi.Caps.ULTRACODE) -> "This server does not support it"
                    info.ultracodeAvailable == false -> "Not available on this model"
                    else -> null
                }
                ChoiceItem(
                    "Ultracode", { if (ultraWhy == null) actions.chooseUltracode(!info.ultracode) },
                    // While working, as the web: "From the next turn" alone.
                    description = ultraWhy ?: if (busy) ModelWords.nextTurn(null, true) else "For big tasks. Not available on older models.",
                    checked = info.ultracode, unavailable = ultraWhy != null,
                )
                val acWhy = AutocompactWords.unavailable(info)
                ChoiceItem(
                    "Auto-compact", { if (acWhy == null) actions.composerMenu(ComposerMenu.Autocompact) },
                    description = if (live) AutocompactWords.description(info, name, busy) else acWhy ?: AutocompactWords.NEXT_START,
                    value = if (live) AutocompactWords.value(info) else ModelWords.autocompact(info.autocompact, info.defaults?.autocompact.orEmpty()),
                    mono = live && AutocompactWords.current(info).toLongOrNull() != null,
                    chevron = acWhy == null, unavailable = acWhy != null,
                )
            }
        }
    }
}

/** "‹ Model": the way back from Effort or Auto-compact to the Model menu, in its place, then a line (the web's backToModel). */
@Composable
private fun BackToModel(actions: ComposerActions) {
    ChoiceItem(BACK_TO_MODEL, { actions.composerMenu(ComposerMenu.Model) }, icon = "chevron-left", tick = false)
    ChoiceSeparator()
}

internal const val BACK_TO_MODEL = "Model"

// ─── Send later (3.5) ─────────────────────────────────────────────────────

/**
 * Send later, from the split Send's chevron: In 1 hour, Tonight, Tomorrow
 * morning (each with its time), Pick a date and time…, then When this turn
 * ends and When the usage limit resets. Each schedules the box's text; an
 * empty box makes them unavailable ("Write a message first").
 */
@Composable
internal fun SendLaterMenu(
    expanded: Boolean, draft: String, limitWarmup: Boolean, editing: Boolean, actions: ComposerActions, close: () -> Unit,
    inPlace: Boolean = false, phone: Boolean = dsPhone(), now: Long = System.currentTimeMillis(),
) {
    ComposerChoice(expanded, close, "Send later", if (editing) "It replaces the scheduled message you are editing" else null, alignEnd = true, inPlace = inPlace, phone = phone) {
        for (c in SendLaterChoice.entries) {
            if (c == SendLaterChoice.TurnEnd) ChoiceSeparator()
            val why = SendLater.unavailable(c, draft, limitWarmup, now)
            ChoiceItem(
                SendLater.title(c), { if (why == null) { if (c != SendLaterChoice.Pick) close(); actions.sendLater(c) } },
                description = why, value = SendLater.time(c, now), mono = true, unavailable = why != null, tick = false,
            )
        }
    }
}

/**
 * "Pick a date and time…": in the menu's place, one field that opens the shared picker (a round moment half an hour
 * ahead to begin with), then Cancel and Schedule. A moment that has passed says so under the field.
 */
@Composable
internal fun SendLaterPick(actions: ComposerActions, close: () -> Unit, inPlace: Boolean = false, phone: Boolean = dsPhone(), now: Long = System.currentTimeMillis()) {
    val opened = remember { now }
    var at by remember { mutableStateOf(SendLater.soon(opened)) }
    var why by remember { mutableStateOf<String?>(null) }
    val title = "Send later"
    val description = "Pick a date and time"
    val body: @Composable ColumnScope.() -> Unit = {
        Column(Modifier.fillMaxWidth().padding(DsDimens.S2), verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsWhenField(at, { at = it; why = null }, DsWhenKind.DateTime, "Date and time", Modifier.fillMaxWidth(), min = SendLater.soon(opened - SendLater.SOON).take(10))
            why?.let { DsFieldError(it) }
            DsFoot(phone) { tall ->
                DsButton("Cancel", close, tall, variant = DsButtonVariant.Ghost)
                DsButton("Schedule", {
                    val ms = SendLater.picked(at, System.currentTimeMillis())
                    if (ms == null) why = "That time has already passed" else { close(); actions.sendLaterAt(ms) }
                }, tall, variant = DsButtonVariant.Primary)
            }
        }
    }
    when {
        phone && inPlace -> DsSheetSurface(title = title, description = description, form = true, dialog = true, content = body)
        inPlace -> DsPopoverPanel(title, description = description, content = body)
        else -> DsPopover(true, close, title, description = description, content = body)
    }
}

// ─── From the chat's sheets ───────────────────────────────────────────────

/** ChatSheet.Mode asked for from elsewhere: the composer's own menu opens instead. */
@Composable
internal fun ModeSheet(ui: ChatUi, a: ChatActions, close: () -> Unit) {
    LaunchedEffect(Unit) { close(); a.composerMenu(ComposerMenu.Mode) }
}

/** ChatSheet.Model asked for from elsewhere (the phone sheet's Context row): the composer's own model menu opens instead. */
@Composable
internal fun ModelSheet(ui: ChatUi, a: ChatActions, close: () -> Unit) {
    LaunchedEffect(Unit) { close(); a.composerMenu(ComposerMenu.Model) }
}

/**
 * One of the composer's menus drawn where it stands, as a menu's panel or
 * (on a phone) a sheet's body: for the pictures, which see no popup or
 * dialog window.
 */
@Composable
fun ComposerMenuPanel(menu: ComposerMenu, info: ComposerInfo, phone: Boolean, draft: String = "", busy: Boolean = false, editing: Boolean = false, now: Long = System.currentTimeMillis()) {
    val none = object : ComposerActions {}
    when (menu) {
        ComposerMenu.Mode -> ModeMenu(true, info, none, {}, inPlace = true, phone = phone)
        ComposerMenu.SendLater -> SendLaterMenu(true, draft, info.limitWarmup, editing, none, {}, inPlace = true, phone = phone, now = now)
        ComposerMenu.SendLaterPick -> SendLaterPick(none, {}, inPlace = true, phone = phone, now = now)
        else -> ModelMenu(menu, info, busy, none, {}, inPlace = true, phone = phone)
    }
}
