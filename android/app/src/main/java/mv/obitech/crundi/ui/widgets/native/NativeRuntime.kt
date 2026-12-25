package mv.obitech.crundi.ui.widgets.native

import androidx.compose.runtime.MutableState
import androidx.compose.runtime.Stable
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import java.time.ZoneId
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import mv.obitech.crundi.api.model.NativeDoc
import mv.obitech.crundi.api.model.NativeFile

/**
 * Where a copy of the widget is drawn (4.11's context): its frame, and whether it is the phone. [face]: a chip's
 * face in the top bar or a More row, which never runs `when` rules (sounds and speech come from the widget's other
 * copies, as the web's `if (!chip) whenTriggers`).
 */
data class NativeContext(val frame: String = "cell", val phone: Boolean = true, val face: Boolean = false)

/** A call's answer: ok, or the server's words for why not. */
data class NativeResult(val ok: Boolean, val error: String? = null, val value: JsonElement? = null)

/**
 * What a native widget needs from its host (the frame that shows it; the host branch wires it to PanelsApi and
 * the widget's data feed). Every call is the server's today, plus 6b's upload and file routes.
 */
interface NativeHost {
    /** POST /api/widgets/call: store.set { key, value }, prompt { text }, emit { name, payload }, action { name, params }. */
    suspend fun call(op: String, args: JsonObject): NativeResult
    /** POST /api/widgets/upload; [progress] 0 to 1 as it goes. Throws with the server's words. */
    suspend fun upload(name: String, mime: String, bytes: ByteArray, progress: (Float) -> Unit): NativeFile
    /** GET /api/widgets/file for a path the widget names (./x, files/x or project-relative). Throws with the server's words. */
    suspend fun fetch(path: String): ByteArray
    /** Such a file streamed into [sink], for a download that goes straight to its place. */
    suspend fun fetchTo(path: String, sink: java.io.OutputStream) { sink.write(fetch(path)) }
    /** The size of such a file (HEAD), or null when it cannot be told. */
    suspend fun size(path: String): Long? = null
    /** The widget's store as the server has it now, or null when it cannot be told. */
    suspend fun storeNow(): JsonObject? = null
    fun openLink(url: String)
    fun toast(text: String)
    /** Says [text] in Cru's voice when voice is set up; false hands it to the device's speech. */
    suspend fun speak(text: String): Boolean = false
    /** The widget's sounds are muted on this device ("Mute sounds" in its "…"). */
    val muted: Boolean get() = false
}

/** A host that does nothing (a picture, a preview): every call fails quietly. */
object NoHost : NativeHost {
    override suspend fun call(op: String, args: JsonObject) = NativeResult(false, "the server cannot be reached")
    override suspend fun upload(name: String, mime: String, bytes: ByteArray, progress: (Float) -> Unit): NativeFile = throw IllegalStateException("the server cannot be reached")
    override suspend fun fetch(path: String): ByteArray = throw IllegalStateException("the server cannot be reached")
    override fun openLink(url: String) {}
    override fun toast(text: String) {}
}

/** One source's current value and error. */
data class Src(val value: JsonElement? = null, val error: String? = null)

/** A field a form or a button's `check` can check. */
internal class FieldReg(
    val id: String,
    val form: String?,
    /** The error words for the value it holds now, or null when it passes. */
    val validate: () -> String?,
    val error: MutableState<String?>,
    /**
     * Test hook only: the field's own save state (the same State the field draws "Saving…", "Saved" and "Not saved"
     * from), here so the screenshot tests (NativeStateScreens) can set it. Nothing in the app reads it.
     */
    val status: MutableState<SaveStatus>? = null,
    /** The field itself: its place, and the files it takes. */
    val field: NField? = null,
    val focus: () -> Unit,
)

/**
 * One copy of a native widget: its sources, store and local state, each key its own State (so new data
 * recomposes only what reads it), its fields and its actions. Made once per copy by [rememberNativeRuntime].
 */
@Stable
class NativeRuntime(
    val doc: NativeDoc,
    val context: NativeContext,
    initialNow: Long,
    override val zone: ZoneId,
    /** Which widget it is a copy of ("<project>/<id>"), so its copies do what a `when` rule asks once between them; "" when it stands alone. */
    private val widget: String = "",
    internal val clock: () -> Long = System::currentTimeMillis,
) : BindCtx {
    internal var host: NativeHost = NoHost
    /** The drawn copy's scope (set by NativeWidget or NativeChipFace); null until then, when launches are dropped. */
    internal var scope: CoroutineScope? = null
    /** Copies a text (set by the composable, which has the clipboard). */
    internal var copy: (String) -> Unit = {}
    /** Hands a download over (set by NativeDownloads, which has the activity's launchers). */
    internal var download: suspend (JsonObject, BindCtx, Boolean) -> String? = { _, _, _ -> "downloads are not available here" }

    private val sources = HashMap<String, MutableState<Src>>()
    private val saved = HashMap<String, MutableState<Pair<Boolean, JsonElement?>>>()
    private val local = HashMap<String, MutableState<JsonElement?>>()
    /** The sources' revisions, as the server counts them (none from an older server). */
    private val revs = HashMap<String, Int>()
    private val nowState = mutableLongStateOf(initialNow)
    override val now: Long get() = nowState.longValue

    /** The store's keys whose value now came from another device or client (the whole store arriving), not from a write here. */
    private val elsewhere = HashSet<String>()
    internal fun fromElsewhere(path: String): Boolean = splitBind(path)?.let { (root, top) -> root == "store" && top in elsewhere } == true

    internal val fields = LinkedHashMap<String, FieldReg>()
    internal val forms = HashMap<String, NativeForm>()
    /** What a download of a table or a chart makes: set by the table or chart while it is drawn. */
    internal val tables = HashMap<String, () -> TableExport>()
    internal val charts = HashMap<String, () -> ChartModel?>()
    /** Each drawn chart's size in dp (its PNG is twice that). */
    internal val chartSizes = HashMap<String, Pair<Float, Float>>()
    internal val sound = NativeSound()

    init {
        for ((k, v) in doc.state) local[k] = mutableStateOf(v)
    }

    private fun src(name: String) = sources.getOrPut(name) { mutableStateOf(Src()) }
    private fun savedSlot(key: String) = saved.getOrPut(key) { mutableStateOf(false to null) }
    private fun localSlot(key: String) = local.getOrPut(key) { mutableStateOf(null) }

    // ─── BindCtx ───

    override fun source(name: String): JsonElement? = src(name).value.value
    override fun sourceError(name: String): String? = src(name).value.error
    override fun store(key: String): JsonElement? = savedSlot(key).value.let { (has, v) -> if (has) v else doc.storeDefaults[key] }
    override fun state(key: String): JsonElement? = localSlot(key).value
    override fun stateAll(): JsonElement = JsonObject(local.mapValues { it.value.value ?: JsonNull })

    // ─── Fed by the host ───

    /** A source's new value (GET /api/widgets/data, the SSE "data"). Only its readers recompose. */
    fun data(name: String, value: JsonElement?, error: String? = null, rev: Int = 0) {
        if (rev > 0) { if (rev < (revs[name] ?: 0)) played?.startedAnew(name); revs[name] = rev }
        val s = src(name)
        val next = Src(value, error?.takeIf { it.isNotEmpty() })
        if (s.value == next) { was = HashMap(revs); return }
        s.value = next
        nowState.longValue = clock()
        whenCheck()
    }

    /** The whole store (the SSE "store", GET /api/widgets/data's store). Keys that did not change touch nothing. */
    fun storeAll(obj: JsonObject?) {
        val o = obj ?: JsonObject(emptyMap())
        var changed = false
        for ((k, v) in o) { val slot = savedSlot(k); if (slot.value != (true to v)) { elsewhere += k; slot.value = true to v; changed = true } }
        for ((k, slot) in saved) if (!o.containsKey(k) && slot.value.first) { elsewhere += k; slot.value = false to null; changed = true }
        if (changed) { nowState.longValue = clock(); whenCheck() }
    }

    /** The first data has arrived: the `when` rules take their starting point now, and fire only on changes after. */
    fun primed() {
        primed = true
        whenCheck()
    }

    // ─── State and store ───

    fun setState(key: String, value: JsonElement?) { localSlot(key).value = value }

    /** Sets a bind path's value: local state at once; a store key at once here and then on the server. Returns the failure's words. */
    suspend fun setBind(path: String, value: JsonElement?): String? {
        val (root, top, rest) = splitBind(path) ?: return NativeWords.NOT_A_KEY
        if (root == "state") {
            setState(top, setIn(state(top), rest, value))
            whenCheck()
            return null
        }
        val next = setIn(store(top), rest, value)
        elsewhere -= top
        savedSlot(top).value = true to next
        whenCheck()
        val r = host.call("store.set", JsonObject(mapOf("key" to JsonPrimitive(top), "value" to (next ?: JsonNull))))
        return if (r.ok) null else r.error ?: NativeWords.DID_NOT_WORK
    }

    fun launch(block: suspend CoroutineScope.() -> Unit): Job? = scope?.launch(block = block)
    /** As [launch], and [always] runs once however it ends: done, failed, cancelled, or never started (no scope). */
    fun launchFinally(always: () -> Unit, block: suspend CoroutineScope.() -> Unit) {
        val once = java.util.concurrent.atomic.AtomicBoolean(false)
        val end = { if (once.compareAndSet(false, true)) always() }
        val job = scope?.launch(block = block)
        if (job == null) end() else job.invokeOnCompletion { end() }
    }

    // ─── Checks (4.5) ───

    /** Checks the named fields (a button's `check`, a form's submit): errors shown, focus to the first. True when all pass. */
    internal fun check(ids: Collection<String>): Boolean {
        var first: FieldReg? = null
        for (id in ids) {
            val f = fields[id] ?: continue
            val e = f.validate()
            f.error.value = e
            if (e != null && first == null) first = f
        }
        first?.focus?.invoke()
        return first == null
    }

    /** The fields a press or a form needs whose file, or drawing, is still on its way. */
    internal fun onTheirWay(which: (FieldReg) -> Boolean): List<FieldReg> = fields.values.filter { which(it) && it.field?.files?.onItsWay == true }

    /** Waits until all of them are there. False when one did not get there: it says why under itself, and has the focus. */
    internal suspend fun waitForFiles(which: List<FieldReg>): Boolean {
        for (r in which) r.field?.files?.sendNow()
        val bad = which.filter { it.field?.files?.arrive() == false }
        bad.firstOrNull()?.focus?.invoke()
        return bad.isEmpty()
    }

    // ─── Actions (4.5) ───

    /** Runs one action or a list of them in order, stopping at the first failure. Null when all went well, else the failure's words. */
    suspend fun run(action: JsonElement?, ctx: BindCtx, form: String? = null): String? = runSteps(action, ctx, form)?.error

    /** A failed run: the step's own words, and the whole line when earlier steps did their part (else null). */
    class StepFailure(val error: String, val line: String?)

    /**
     * Runs one action or a list in order, stopping at the first failure (the web's runActions). [done] is what ran
     * before these (a form's own save is "saved"); when something was done, the failure names it, so the line never
     * reads as if nothing happened (F215).
     */
    suspend fun runSteps(action: JsonElement?, ctx: BindCtx, form: String? = null, done: List<String> = emptyList()): StepFailure? {
        val list = when (action) { is JsonArray -> action.toList(); is JsonObject -> listOf(action); else -> return null }
        val did = done.toMutableList()
        for (a in list) {
            val ao = a as? JsonObject ?: continue
            val words = NativeWords.stepWords(ao.s("kind"), ao.s("name"))
            val err = NativeActions.run(this, ao, ctx, form)
            if (err != null) return StepFailure(err, if (did.isEmpty()) null else NativeWords.stepFailed(did, words.second, err))
            // A repeat is said once, wherever it comes (F232).
            if (words.first.isNotEmpty() && words.first !in did) did += words.first
        }
        return null
    }

    // ─── when (4.5, sound rules) ───

    private var primed = false
    private val whenLast = HashMap<Int, Boolean>()
    private var played: WhenPlayed? = null
    /** The revisions at which the rules were last looked at. */
    private var was: Map<String, Int> = emptyMap()

    private fun whenCheck() {
        val rules = doc.whenRules ?: return
        if (!primed || closed || context.face) return
        val shared = played ?: WhenPlayed.open(widget).also { played = it }
        rules.forEachIndexed { i, r ->
            val o = r as? JsonObject ?: return@forEachIndexed
            val names = HashSet<String>()
            val on = NativeBind.evalCond(o["if"], object : BindCtx by this {
                override fun source(name: String): JsonElement? { names += name; return this@NativeRuntime.source(name) }
            })
            val before = whenLast.put(i, on)
            if (before == null || before == on) return@forEachIndexed
            if (!shared.playsNow(this, "$i#${o["if"]}", names, on, revs, was, clock()) || host.muted) return@forEachIndexed
            val todo = o["do"]
            val list = if (todo is JsonArray) todo.toList() else listOfNotNull(todo)
            launch { for (a in list) { val ao = a as? JsonObject ?: continue; if (ao.s("kind") in setOf("sound", "speak")) NativeActions.run(this@NativeRuntime, ao, this@NativeRuntime, null) } }
        }
        was = HashMap(revs)
    }

    /** Whether this copy is off the screen: what is still on its way to its store gets there, and nothing sounds. */
    internal var closed = false
        private set
    internal fun opened() { closed = false }
    internal fun closed() { closed = true; played?.close(this); played = null; whenLast.clear() }
}

/**
 * What the `when` rules of a widget have played, for all its copies in the app (its pane, its popover, one opened later;
 * scripts/fixtures/native-widgets/when.json, the web's playsNow). It is kept for the widget, not for a copy, with the
 * revisions the rule's sources had then: a rule plays again once a copy heard it turn false, or was itself still false at a
 * later revision; an older revision than it played at counts for nothing. The last copy takes it along.
 */
internal class WhenPlayed private constructor(private val widget: String) {
    private class Rule(var on: Boolean, val at: HashMap<String, Int>, val by: NativeRuntime, val time: Long)
    private val rules = HashMap<String, Rule>()
    private var copies = 0

    /** A server that began again counts its revisions from the start. */
    fun startedAnew(source: String) { for (r in rules.values) r.at.remove(source) }

    /**
     * [by] heard [rule], which reads [names], turn true (or false): whether it plays now. [revs]: the revisions it has;
     * [was]: those at which it last looked.
     */
    fun playsNow(by: NativeRuntime, rule: String, names: Set<String>, now: Boolean, revs: Map<String, Int>, was: Map<String, Int>, time: Long): Boolean {
        val r = rules[rule]
        if (r != null && below(revs, r.at)) return false
        if (!now) { r?.on = false; return false }
        if (r != null && if (r.on) !below(r.at, was) else r.by !== by && !below(r.at, revs) && time - r.time < SAME_TURN) return false
        rules[rule] = Rule(true, HashMap(revs.filterKeys { it in names }), by, time)
        return true
    }

    fun close(copy: NativeRuntime) {
        for (r in rules.values) if (r.by === copy) r.on = false
        if (--copies == 0) all.remove(widget)
    }

    companion object {
        /** Another copy's turn within this, with nothing newer in the data, is the same one. */
        private const val SAME_TURN = 2000L
        private val all = HashMap<String, WhenPlayed>()
        /** What a new copy of [widget] ("" when it stands alone) shares with the others. */
        fun open(widget: String): WhenPlayed = (if (widget.isEmpty()) WhenPlayed("") else all.getOrPut(widget) { WhenPlayed(widget) }).also { it.copies++ }
        private fun below(a: Map<String, Int>, b: Map<String, Int>) = a.any { (k, v) -> b[k]?.let { v < it } == true }
    }
}

/** A form's fields not yet saved (4.5): each field shows its draft, else the store's value. */
@Stable
internal class NativeForm(val id: String) {
    val drafts = androidx.compose.runtime.mutableStateMapOf<String, JsonElement?>()
    /** The alert line under the form when its submit failed, whole ("Could not send: …", or what was done first). */
    val failure = mutableStateOf<String?>(null)
    val busy = mutableStateOf(false)
}
