package mv.obitech.crundi.ui.panels

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import mv.obitech.crundi.api.ApiException
import mv.obitech.crundi.api.model.Widget
import mv.obitech.crundi.api.str
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.Loader
import mv.obitech.crundi.ui.operations.rememberLoad
import mv.obitech.crundi.ui.shell.LocalAppServices

/*
 * The widgets of the project on screen, and the small rules the web's
 * crundi-widgets.js applies to them (placement, order, chip values, meta).
 * Kotlin names keep "Panel" (build spec 6, D15); every word a person reads
 * says widget.
 */

/** When it last changed, in ms (the server sends a number; older ones a string). */
fun Widget.updatedMs(): Long = (updatedAt as? JsonPrimitive)?.let { it.longOrNull ?: it.contentOrNull?.toDoubleOrNull()?.toLong() } ?: 0L

/**
 * Where a widget shows right now, as the web's placeOf: none (closed, the
 * Widgets tab only, inline, or a dock whose chat is gone), cell, dock or chip.
 * [liveChats] null means "do not know" (treat a dock as docked).
 */
fun placeOf(w: Widget, liveChats: Set<String>? = null): String = when {
    !w.open -> "none"
    w.slot == "dock" && w.chat.isEmpty() -> "cell"
    w.slot == "dock" -> if (liveChats == null || w.chat in liveChats) "dock" else "none"
    w.slot == "inline" || w.slot == "tab" -> "none"
    else -> w.slot
}

/** The Widgets tab's order: open first, then the most recently changed. */
fun sortForTab(list: List<Widget>): List<Widget> = list.sortedWith(compareBy<Widget> { if (it.open) 0 else 1 }.thenByDescending { it.updatedMs() })

/** One group of the Widgets tab's list (O6): its head ("In the top bar", "Widgets") and its widgets in the tab's order. */
data class TabGroup(val title: String, val widgets: List<Widget>)

/** The head of the tab list's group of top-bar chips. */
const val TOP_BAR_GROUP = "In the top bar"

/** The Widgets tab's list, grouped (O6): the open chips first under "In the top bar", then the rest under "Widgets". */
fun tabGroups(list: List<Widget>): List<TabGroup> {
    val sorted = sortForTab(list)
    val top = sorted.filter { it.isChip }
    val rest = sorted.filter { !it.isChip }
    return buildList {
        if (top.isNotEmpty()) add(TabGroup(TOP_BAR_GROUP, top))
        // The rest have a heading only under the top bar's group (as the web's: one list otherwise).
        if (rest.isNotEmpty()) add(TabGroup(if (top.isNotEmpty()) "Widgets" else "", rest))
    }
}

/** The list in the order the tab shows it (the groups one after another): what the phone's strip and the first pick read. */
fun tabOrder(list: List<Widget>): List<Widget> = tabGroups(list).flatMap { it.widgets }

/** Where a widget sits, as one word at the end of its row in the Widgets tab (the web's WHERE_WORD). */
val WHERE_WORDS = mapOf("dock" to "docked", "cell" to "pane", "tab" to "tab", "inline" to "inline", "chip" to "top bar")

/** The word at the end of a widget's row in the Widgets tab list: closed, or where it sits. */
fun statusWord(w: Widget): String = if (!w.open) "closed" else WHERE_WORDS[w.slot] ?: w.slot

/** The word or badge at the end of a widget's row in the Widgets tab (O6): global, approve, error, or where it sits. */
fun tabBadge(w: Widget, failed: Boolean = false): Pair<String, WidgetTone?> = when {
    w.needsGrant -> "approve" to WidgetTone.Warn
    w.faults > 0 || failed -> "error" to WidgetTone.Bad
    w.global -> "global" to WidgetTone.Neutral
    else -> statusWord(w) to null
}

/**
 * The end of a row in the tab's list: [tabBadge], except in the top bar's group, where "top bar" would say again
 * what the group's head says: a badge there when there is one, otherwise nothing.
 */
fun tabRowEnd(w: Widget, topBarGroup: Boolean, failed: Boolean = false): Pair<String, WidgetTone?>? = tabBadge(w, failed).takeIf { !topBarGroup || it.second != null }

/** What a widget's dot says to a screen reader (the web's statusWord). */
fun tabDotWord(w: Widget, failed: Boolean = false): String = when {
    w.needsGrant -> "Waiting for your approval"
    failed -> "It could not be loaded"
    w.faults > 0 -> "It reported an error"
    w.open -> "Open"
    else -> "Closed"
}

/** A widget's status dot in the tab's list (3.8): --warn waiting for approval, --bad with faults, --ok open, hollow closed. */
fun tabDot(w: Widget, failed: Boolean = false): WidgetTone = when {
    w.needsGrant -> WidgetTone.Warn
    w.faults > 0 || failed -> WidgetTone.Bad
    w.open -> WidgetTone.Ok
    else -> WidgetTone.Closed
}

/** What a dot, badge or chip's tone says. */
enum class WidgetTone { Ok, Warn, Bad, Neutral, Closed, Info }

/** The word in the picker of a widget pane (3.7). */
fun pickerWord(w: Widget, liveChats: Set<String>? = null): String = when {
    !w.open -> "closed"
    else -> when (placeOf(w, liveChats)) {
        "cell" -> "already open"
        "dock" -> "docked to a chat"
        "chip" -> "in the top bar"
        else -> "in the Widgets tab"
    }
}

/** The slots a person moves a widget between (the web's MOVABLE): inline is Claude's to choose, never offered. */
val MOVABLE_SLOTS = listOf("dock", "cell", "tab", "chip")

/**
 * The rows of "Move to" for [w], as the web's: the movable slots (dock only when it has a chat), each with its
 * label; a widget sitting where nobody moves one to (inline) has that place first, ticked.
 */
fun movableSlots(w: Widget): List<Pair<String, String>> = buildList {
    if (w.slot !in MOVABLE_SLOTS) add(w.slot to (Widget.SLOT_LABELS[w.slot] ?: w.slot))
    for (s in MOVABLE_SLOTS) if (s != "dock" || w.chat.isNotEmpty()) add(s to Widget.SLOT_LABELS.getValue(s))
}

/** Keep as a row with a switch (a "…" menu, the phone's sheet), as the web's keepRow (O5). */
const val KEEP_TITLE = "Keep"
const val KEEP_DESC = "Keep after the task"

/** Keep as the tab bar's button (O5): Keep / Kept, with what it does. */
fun keepLabel(w: Widget): String = if (w.kept) "Kept" else "Keep"
fun keepHint(w: Widget): String = if (w.kept) "Kept after the task. Tap to let it go with the task." else "Keep this widget after the task is done"

/** What "Move to" says once done, as the web's note. */
fun movedWords(slot: String): String = "Moved to: " + (Widget.SLOT_LABELS[slot] ?: slot)

/**
 * The note after Make global or back (the web's toast): made global, how many of this project's files it still
 * reads where they are ("Now global: shown in every project. It still reads 2 files from this project").
 */
fun scopeWords(global: Boolean, inPlace: Int = 0): String = when {
    !global -> "Back in this project only"
    inPlace > 0 -> "Now global: shown in every project. It still reads $inPlace file${if (inPlace == 1) "" else "s"} from this project"
    else -> "Now global: shown in every project"
}

/**
 * The dot of a labelled chip (3.4): its tone from the data when the chip names one ({ path, map, else }), else
 * none. [path] reads "<source>.<a>" or, within the chip's own [source], "<a>".
 */
fun chipTone(tone: JsonElement?, source: String, value: JsonElement?): WidgetTone? {
    val t = tone as? JsonObject ?: return null
    val path = (t["path"] as? JsonPrimitive)?.contentOrNull ?: return null
    val map = t["map"] as? JsonObject
    val data = mapOf(source to value)
    val v = WidgetFormat.readPath(path, data) ?: WidgetFormat.readPath("$source.$path", data)
    val key = if (v == null || v == JsonNull) null else WidgetFormat.toText(v, "")
    val name = key?.let { (map?.get(it) as? JsonPrimitive)?.contentOrNull } ?: (t["else"] as? JsonPrimitive)?.contentOrNull
    // The design system's tones: ok, warn, bad and info a coloured dot; default and muted the plain --t3 dot (the web's).
    return when (name) { "ok" -> WidgetTone.Ok; "warn" -> WidgetTone.Warn; "bad" -> WidgetTone.Bad; "info" -> WidgetTone.Info; "default", "muted" -> WidgetTone.Neutral; else -> null }
}

/** The value at a dotted [path], as the chip shows it: text, at most 60 characters. */
fun chipText(value: JsonElement?, path: String): String {
    var cur: JsonElement? = value
    if (path.isNotEmpty()) for (part in path.split('.')) {
        cur = when (cur) {
            is JsonObject -> cur[part]
            is JsonArray -> part.toIntOrNull()?.let { cur.getOrNull(it) }
            else -> null
        } ?: return ""
    }
    return when (cur) {
        null, JsonNull -> ""
        is JsonPrimitive -> cur.content
        else -> cur.toString()
    }.take(60)
}

/** Claude's check renders (GET /api/widgets/renders): one per frame and state. */
data class PanelShot(val frame: String, val state: String) {
    val name get() = "$frame--$state"
    val label get() = frame + if (state != "live") " · $state" else ""
}

fun parseShots(renders: JsonObject?): Pair<List<PanelShot>, Long> {
    val shots = (renders?.get("shots") as? JsonArray).orEmpty().mapNotNull { e ->
        val o = e as? JsonObject ?: return@mapNotNull null
        PanelShot(o.str("frame") ?: return@mapNotNull null, o.str("state") ?: "live")
    }
    return shots to ((renders?.get("at") as? JsonPrimitive)?.longOrNull ?: 0L)
}

/** The project the shell shows ("" for none: global widgets only). */
@Composable
fun currentPanelProject(): String {
    val shell by LocalAppServices.current.shell.state.collectAsStateWithLifecycle()
    return shell.currentProject.orEmpty()
}

/** The chips' values (chip id to text), loaded for open chips and on their data events. */
@Composable
fun rememberChipValues(project: String, widgets: List<Widget>): Map<String, String> {
    val api = LocalAppServices.current.api
    var values by remember(project) { mutableStateOf(emptyMap<String, String>()) }
    val chips = widgets.filter { it.isChip && it.chip?.source?.isNotEmpty() == true }
    suspend fun load(w: Widget) {
        val c = w.chip ?: return
        val d = try { api?.widgets?.data(project, w.id, c.source) } catch (e: ApiException) { null } ?: return
        values = values + (w.id to chipText(d.data[c.source]?.value, c.path))
    }
    LaunchedEffect(api, project, chips.map { it.id + ":" + it.rev }) { chips.forEach { load(it) } }
    LaunchedEffect(api, project, chips.map { it.id }) {
        api ?: return@LaunchedEffect
        api.events.changes("widget").collect { ev ->
            if (ev.data.str("kind") != "data") return@collect
            val w = chips.firstOrNull { it.id == ev.id } ?: return@collect
            val src = ev.data.str("source")
            if (src == null || src == w.chip?.source) load(w)
        }
    }
    return values
}

/**
 * The meta beside [w]'s title (O9): worked out from its sources' values, loaded for the sources the meta names and
 * again on their data events; [said] is a complex widget's own crundi.meta text, which wins while it has one.
 * Nothing is loaded for a widget without a meta (and an older server sends none).
 */
@Composable
fun rememberWidgetMeta(project: String, w: Widget?, said: String? = null): String {
    val api = LocalAppServices.current.api
    val sources = remember(w?.meta) { metaSources(w?.meta) }
    var values by remember(project, w?.id) { mutableStateOf(emptyMap<String, JsonElement?>()) }
    if (w != null && sources.isNotEmpty()) {
        suspend fun load(src: String?) {
            val d = try { api?.widgets?.data(project, w.id, src) } catch (e: ApiException) { null } ?: return
            values = values + d.data.filterKeys { it in sources }.mapValues { it.value.value }
        }
        LaunchedEffect(api, project, w.id, w.rev, sources) { if (sources.size == 1) load(sources.first()) else load(null) }
        LaunchedEffect(api, project, w.id, sources) {
            api ?: return@LaunchedEffect
            api.events.changes("widget").collect { ev ->
                if (ev.id != w.id || ev.data.str("kind") != "data") return@collect
                val src = ev.data.str("source")
                if (src == null || src in sources) load(src)
            }
        }
    }
    return shownMeta(w, values, said)
}

/** An inline card's meta while its widget is a pane (the web's inlineNode). */
const val IN_A_PANE = "In a pane"

/**
 * Whether an inline card is the placeholder of a pane: the widget [w] of the card's [cardProject], the project the
 * shell shows, open and placed as a pane.
 */
fun inlineInPane(w: Widget?, cardProject: String, shownProject: String): Boolean =
    w != null && panelKey(cardProject) == panelKey(shownProject) && w.open && w.slot == "cell"

/** A widget's title where it has none yet (spec 3.14: the widget's title, fallback "Widget"; never its id). */
const val WIDGET_FALLBACK = "Widget"

/** The title a widget is shown by. */
val Widget.shownTitle: String get() = title.ifEmpty { WIDGET_FALLBACK }

/** One "show this widget in the Widgets tab": its id, and the project it is in when the asker knows it. */
data class WidgetAsk(val id: String, val project: String? = null)

/**
 * Opens the Widgets tab at one widget (the "…" menus' "Open in the Widgets tab", a /?widget= link): the screen that
 * asks sets the widget here and goes to the tab, whose route takes it once (switching to [WidgetAsk.project] first
 * when it names another).
 */
object WidgetsTabBus {
    private val wanted = kotlinx.coroutines.flow.MutableStateFlow<WidgetAsk?>(null)
    val asked: kotlinx.coroutines.flow.StateFlow<WidgetAsk?> get() = wanted
    fun open(id: String, project: String? = null) { wanted.value = WidgetAsk(id, project?.ifEmpty { null }) }
    private var switched: WidgetAsk? = null
    /** The tab has shown it. */
    fun taken(a: WidgetAsk) { wanted.compareAndSet(a, null); if (switched == a) switched = null }
    /** The tab switched project for [a] (once per ask). */
    fun switchedFor(a: WidgetAsk) { switched = a }
    fun hasSwitched(a: WidgetAsk): Boolean = switched == a
}

/** What the Widgets tab does with an ask ([widgetAskStep]). */
sealed interface AskStep {
    /** Switch to this project (its alias as the app knows it), once. */
    data class Switch(val alias: String) : AskStep
    /** Show it in the project shown now. */
    data object Here : AskStep
    /** The projects are not known yet: keep the ask. */
    data object Wait : AskStep
}

/**
 * What the Widgets tab does for an ask naming [asked] while it shows [current], with the projects the app [known]s:
 * switch once to a known project ([tried] says the switch was made for this ask already), or take it in the project
 * shown. A project shown under another case is the same project; one the app does not know (deleted, mistyped) is
 * never switched to, so a bad alias never becomes the chosen project and never pulls the person back.
 */
fun widgetAskStep(asked: String?, current: String, known: List<String>, tried: Boolean): AskStep {
    if (asked.isNullOrEmpty() || tried || panelKey(asked) == panelKey(current)) return AskStep.Here
    if (known.isEmpty()) return AskStep.Wait
    val to = known.firstOrNull { it == asked } ?: known.firstOrNull { panelKey(it) == panelKey(asked) }
    return if (to == null) AskStep.Here else AskStep.Switch(to)
}

/** Plain helper for screens that only want a value. */
fun <T> Load<List<T>>.items(): List<T> = valueOrNull.orEmpty()
