package mv.obitech.crundi.voice

import android.media.MediaPlayer
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.io.File
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mv.obitech.crundi.api.AwayClass
import mv.obitech.crundi.api.BrainStats
import mv.obitech.crundi.api.DeepgramVoice
import mv.obitech.crundi.api.MemoryFile
import mv.obitech.crundi.api.MemoryHit
import mv.obitech.crundi.api.VoiceApi
import mv.obitech.crundi.api.VoiceAway
import mv.obitech.crundi.api.VoiceMemory
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.VoiceWakeups
import mv.obitech.crundi.api.WakeItem
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsCheckbox
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.DsTextArea
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.operations.Actions
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.SettingsAsk
import mv.obitech.crundi.ui.operations.SettingsCard
import mv.obitech.crundi.ui.operations.SettingsColumn
import mv.obitech.crundi.ui.operations.SettingsForm
import mv.obitech.crundi.ui.operations.SettingsLoaded
import mv.obitech.crundi.ui.operations.SettingsNumberRow
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.operations.SettingsPageFrame
import mv.obitech.crundi.ui.operations.SettingsPart
import mv.obitech.crundi.ui.operations.SettingsPickRow
import mv.obitech.crundi.ui.operations.SettingsUnsaved
import mv.obitech.crundi.ui.operations.SettingsQuestion
import mv.obitech.crundi.ui.operations.SettingsTextRow
import mv.obitech.crundi.ui.operations.SettingsWhen
import mv.obitech.crundi.ui.operations.SettingsWords
import mv.obitech.crundi.ui.operations.question
import mv.obitech.crundi.ui.operations.spendDay
import mv.obitech.crundi.ui.operations.withNow
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsDimens

/*
 * Cru › Voice assistant (build spec 7c, 2.2; the web's crundi-settings-cru.js): Cru's settings on the server, shared by
 * every device. What belongs to one phone (the side key, the microphone and screen times, "Hey Cru", the phone's own
 * voice) stays in that phone's page, a row at the end here. Kid mode and the PIN are pages of their own.
 *
 * A newer app on an older server: whatever the server does not report is left out, and a server without the assistant
 * says so.
 */
data class CruSettingsUi(
    /** The server's capabilities, for the parts an older server has none of. */
    val caps: Set<String> = emptySet(),
    /** Null while loading; [error] says why it isn't there. */
    val server: VoiceSettings? = null,
    val error: String = "",
    val deepgram: List<DeepgramVoice> = emptyList(),
    /** The voices were asked for (they may be none). */
    val voicesRead: Boolean = true,
    val busy: Boolean = false,
    /** The notebook (capability "voice-memory"); null when the server has none. */
    val memory: MemoryUi? = null,
    /** The brains compared; null when the server has none to compare. */
    val stats: BrainStats? = null,
    /** Cru's tickers and triggers (capability "voice-wakeups"); null when the server has none. */
    val wakeups: WakeupsUi? = null,
    /** "Your voice" (capability "voice-speaker"); null when the server has none. */
    val speaker: SpeakerUi? = null,
    val now: Long = System.currentTimeMillis(),
)

/** Tickers and triggers as the server has them; [busy] the ids being changed now. */
data class WakeupsUi(val loaded: VoiceWakeups? = null, val error: String = "", val busy: Set<String> = emptySet())

/** The notebook: files as the server has them, the search, and how saving one goes. */
data class MemoryUi(
    val loaded: VoiceMemory? = null,
    val error: String = "",
    val query: String = "",
    val hits: List<MemoryHit>? = null,
    val searching: Boolean = false,
    val saving: Boolean = false,
    val saveError: String? = null,
)

/** The four numbers of Spending limits, saved together. */
data class CruLimits(val claudeUsd: Double, val claudeDay: Int, val deepgramUsd: Double, val deepgramDay: Int)

@Immutable
class CruSettingsEvents(
    val onBack: () -> Unit = {},
    val onCloseNote: () -> Unit = {},
    val onRetry: () -> Unit = {},
    /** Cru's voice; "" each device speaks with its own. */
    val onVoice: (String) -> Unit = {},
    val onHear: (String) -> Unit = {},
    val onModel: (String) -> Unit = {},
    val onEffort: (String) -> Unit = {},
    val onBrain: (String) -> Unit = {},
    val onCliIdle: (Int) -> Unit = {},
    val onScreenClose: (Int) -> Unit = {},
    val onLimits: (CruLimits, () -> Unit) -> Unit = { _, _ -> },
    val onPause: (Int) -> Unit = {},
    val onRate: (Double) -> Unit = {},
    val onVolume: (Int) -> Unit = {},
    val onAdminMode: (Boolean) -> Unit = {},
    val onAway: (Boolean) -> Unit = {},
    /** What Cru may do on its own: one class on (true) or off. */
    val onAwayClass: (String, Boolean) -> Unit = { _, _ -> },
    val onAwayStop: () -> Unit = {},
    val onWakeupSwitch: (String, Boolean) -> Unit = { _, _ -> },
    val onWakeupDelete: (String) -> Unit = {},
    val speaker: SpeakerEvents = SpeakerEvents(),
    /** The keys typed (VoiceApi.KEYS to what is in them), and what to do once saved. */
    val onKeys: (Map<String, String>, () -> Unit) -> Unit = { _, _ -> },
    val onReset: () -> Unit = {},
    /** A notebook file with its new text ("" forgets it), and what to do once saved. */
    val onMemorySave: (String, String, () -> Unit) -> Unit = { _, _, _ -> },
    val onMemoryOpen: () -> Unit = {},
    val onMemoryQuery: (String) -> Unit = {},
    /** This phone's own voice settings. */
    val onDevice: () -> Unit = {},
)

/** The words and numbers of Cru's settings, as the web says them (tested). */
object CruWords {
    val SPEEDS = listOf(0.85, 1.0, 1.15, 1.3, 1.5)
    val VOLUMES = listOf(25, 40, 55, 70, 85, 100)
    val PAUSES = listOf(1500, 2000, 2500, 3000, 4000)
    val CLOSES = listOf(30, 45, 60, 120, 300)
    val IDLES = listOf(5, 10, 15, 30, 60, 120)
    val BRAINS = listOf("api" to "Claude API", "claude-code" to "Claude Code")
    const val DEVICE_VOICE = "The device’s own"

    /** 12.0 is "12", 1.15 is "1.15". */
    fun number(n: Double): String = if (n == Math.floor(n)) n.toLong().toString() else "%.2f".format(Locale.US, n).trimEnd('0').trimEnd('.')
    fun money(n: Double): String = "$" + "%.2f".format(Locale.US, n)
    /** A spending limit as its field shows it: none ([VoiceApi.NO_LIMIT_USD]) is an empty box. */
    fun limitField(n: Double): String = if (n >= VoiceApi.NO_LIMIT_USD) "" else number(n)
    /** The limit a field asks for: empty is none (the most the server takes: it has no word for none), a typed 0 stays 0; null: not a number. */
    fun limitOf(t: String): Double? = if (t.isBlank()) VoiceApi.NO_LIMIT_USD else t.toDoubleOrNull()
    /** 2500 is "2.5 seconds". */
    fun seconds(ms: Int): String = number(ms / 1000.0) + " seconds"
    fun silence(sec: Int): String = when {
        sec < 60 -> "$sec seconds"
        sec % 60 != 0 -> "${sec / 60} min ${sec % 60} s"
        else -> "${sec / 60} minute" + (if (sec == 60) "" else "s")
    }
    fun speed(r: Double): String = if (kotlin.math.abs(r - 1) < 0.001) "Normal" else number(r) + "x"
    fun effort(e: String): String = when (e) { "low" -> "Low"; "medium" -> "Medium"; "high" -> "High"; "xhigh" -> "Extra high"; "max" -> "Max"; else -> e }
    /** The voices that fit both filters; one that does not say its accent or gender is kept. */
    fun voices(all: List<DeepgramVoice>, british: Boolean, male: Boolean): List<DeepgramVoice> = all.filter { v ->
        (!british || v.accent.isEmpty() || BRITISH.containsMatchIn(v.accent)) && (!male || v.gender.isEmpty() || v.gender.equals("male", true) || v.gender.equals("masculine", true))
    }
    private val BRITISH = Regex("brit|uk|england", RegexOption.IGNORE_CASE)
}

@Composable
fun CruSettingsRoute() {
    val app = LocalAppServices.current
    val nav = LocalNavigator.current
    val ctx = LocalContext.current
    val inspecting = LocalInspectionMode.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val v = app.api.voice
    val scope = rememberCoroutineScope()
    var ui by remember { mutableStateOf(CruSettingsUi(caps = shell.capabilities.toSet(), voicesRead = false)) }
    LaunchedEffect(shell.capabilities) { ui = ui.copy(caps = shell.capabilities.toSet()) }
    var note by remember { mutableStateOf<Actions.Note?>(null) }
    var search by remember { mutableStateOf<Job?>(null) }
    var seq by remember { mutableIntStateOf(0) }
    val preview = remember { arrayOfNulls<MediaPlayer>(1) }
    DisposableEffect(Unit) { onDispose { preview[0]?.release() } }
    val hasMemory = VoiceApi.MEMORY in shell.capabilities
    val hasWakeups = VoiceApi.WAKEUPS in shell.capabilities
    val hasSpeaker = VoiceApi.SPEAKER in shell.capabilities
    val hasShortWords = VoiceApi.SHORT_WORDS in shell.capabilities
    // Enrolling: the phone's microphone at 16 kHz, as the voice screen hears it.
    val rec = remember { arrayOfNulls<MicStream>(1) }
    val recBuf = remember { java.io.ByteArrayOutputStream() }
    var recLevel by remember { mutableStateOf(0f) }
    DisposableEffect(Unit) { onDispose { rec[0]?.stop(); rec[0] = null; HeyCrundi.training(false) } }

    fun say(text: String, error: Boolean = false) { note = Note(text, error) }
    fun withServer(s: VoiceSettings) = ui.copy(server = s)
    fun memory(change: (MemoryUi) -> MemoryUi) { ui.memory?.let { ui = ui.copy(memory = change(it)) } }
    fun loadStats() { scope.launch { val got = runCatching { v.brainStats() }.getOrNull(); ui = ui.copy(stats = got) } }
    fun loadMemory() {
        if (!hasMemory) { ui = ui.copy(memory = null); return }
        scope.launch {
            val m = ui.memory ?: MemoryUi()
            ui = try { val got = v.memory(); ui.copy(memory = (ui.memory ?: m).copy(loaded = got, error = "")) }
            catch (e: Exception) { ui.copy(memory = m.copy(error = errorOrUnsupported(e))) }
        }
    }
    fun wakeups(change: (WakeupsUi) -> WakeupsUi) { ui.wakeups?.let { ui = ui.copy(wakeups = change(it)) } }
    fun loadWakeups() {
        if (!hasWakeups) { ui = ui.copy(wakeups = null); return }
        scope.launch {
            val w = ui.wakeups ?: WakeupsUi()
            ui = try {
                val got = v.wakeups()
                if (got == null) ui.copy(wakeups = null) else ui.copy(wakeups = (ui.wakeups ?: w).copy(loaded = got, error = ""))
            } catch (e: Exception) { ui.copy(wakeups = w.copy(error = e.message ?: "Could not load the tickers and triggers")) }
        }
    }
    fun changeWakeup(id: String, action: String) {
        wakeups { it.copy(busy = it.busy + id) }
        scope.launch {
            try {
                val got = v.wakeup(id, action)
                wakeups { it.copy(loaded = got, busy = it.busy - id, error = "") }
            } catch (e: Exception) {
                wakeups { it.copy(busy = it.busy - id) }
                say(e.message ?: "Not changed", true)
            }
        }
    }
    fun spk(change: (SpeakerUi) -> SpeakerUi) { ui.speaker?.let { ui = ui.copy(speaker = change(it)) } }
    fun loadSpeaker() {
        if (!hasSpeaker) { ui = ui.copy(speaker = null); return }
        scope.launch {
            val cur = ui.speaker ?: SpeakerUi()
            ui = try {
                val got = v.speaker()
                if (got == null) ui.copy(speaker = null) else ui.copy(speaker = (ui.speaker ?: cur).copy(status = got, error = "", wordsOk = hasShortWords))
            } catch (e: Exception) { ui.copy(speaker = cur.copy(error = e.message ?: "Could not load your voice")) }
        }
    }
    fun endEnrol(msg: String, bad: Boolean) {
        rec[0]?.stop(); rec[0] = null
        HeyCrundi.training(false)
        spk { it.copy(active = false, recording = false, busy = false, msg = msg, bad = bad) }
    }
    fun stopRecording() {
        val m = rec[0] ?: return
        m.stop(); rec[0] = null
        val pcm = synchronized(recBuf) { recBuf.toByteArray() }
        val restart = ui.speaker?.let { Enrolment.restart(it) } ?: true
        val word = ui.speaker?.takeIf { it.words }?.pos
        spk { it.copy(recording = false, busy = true, msg = "Checking", bad = false) }
        scope.launch {
            val r = runCatching { if (word != null) v.enrolWord(pcm, Enrolment.RATE, word, restart) else v.enrolPhrase(pcm, Enrolment.RATE, restart) }
                .getOrElse { mv.obitech.crundi.api.EnrolReply(ok = false, error = it.message ?: "Could not reach the server") }
            if (ui.speaker?.active == true) spk { Enrolment.after(it, r) }
        }
    }
    fun startRecording() {
        if (androidx.core.content.ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            spk { it.copy(msg = "Allow the microphone for Crundi (Android settings, Apps, Crundi, Permissions), then try again.", bad = true) }
            return
        }
        synchronized(recBuf) { recBuf.reset() }
        val m = MicStream(Enrolment.RATE) { bytes, level ->
            recLevel = level
            val full = synchronized(recBuf) { recBuf.write(bytes); recBuf.size() >= Enrolment.RATE * 2 * Enrolment.MAX_SECONDS }
            if (full) scope.launch { stopRecording() }
        }
        if (!m.start()) { spk { it.copy(msg = "The microphone could not be opened. Is another app using it?", bad = true) }; return }
        rec[0] = m
        spk { it.copy(recording = true, msg = "", bad = false) }
    }
    fun save(done: String? = null, then: () -> Unit = {}, call: suspend () -> VoiceSettings) {
        ui = ui.copy(busy = true)
        scope.launch {
            try { ui = withServer(call()).copy(busy = false); if (done != null) say(done); then() }
            catch (e: Exception) { ui = ui.copy(busy = false); say("Not saved: " + errorOrUnsupported(e), true) }
        }
    }

    LaunchedEffect(seq) {
        if (inspecting) return@LaunchedEffect
        try {
            ui = withServer(v.settings()).copy(error = "")
            if (ui.server?.deepgramKeySet == true) runCatching { v.voices() }.getOrNull()?.let { ui = ui.copy(deepgram = it.voices) }
            ui = ui.copy(voicesRead = true)
            if (ui.server?.brain?.isNotEmpty() == true) loadStats()
            loadMemory()
            loadWakeups()
            loadSpeaker()
        } catch (e: Exception) {
            ui = ui.copy(error = if (VoiceApi.unsupported(e)) ErrorWords.NOT_SUPPORTED else errorOrUnsupported(e))
        }
    }
    // Cru made, changed or fired one ('voice-wakeups' on the event stream): the list again.
    LaunchedEffect(hasWakeups) {
        if (inspecting || !hasWakeups) return@LaunchedEffect
        app.api.events.changes("voice-wakeups").collect { loadWakeups() }
    }

    val shown = ui.speaker?.let { sp -> if (sp.recording) ui.copy(speaker = sp.copy(level = recLevel)) else ui } ?: ui
    CruSettingsScreen(shown, note, CruSettingsEvents(
        onBack = { nav.back() },
        onCloseNote = { note = null },
        onVoice = { id -> save { v.save(ttsVoice = id) } },
        onHear = { model ->
            scope.launch {
                try {
                    val mp3 = v.speak(VoiceSettingsActivity.SAMPLE, model)
                    val f = withContext(Dispatchers.IO) { File(ctx.cacheDir, "voice-preview.mp3").apply { writeBytes(mp3) } }
                    preview[0]?.release()
                    preview[0] = MediaPlayer().apply { setDataSource(f.path); setOnPreparedListener { it.start() }; prepareAsync() }
                } catch (e: Exception) { say("Could not play that voice", true) }
            }
        },
        onModel = { save { v.save(model = it) } },
        onEffort = { save { v.save(effort = it) } },
        onBrain = { b -> save(then = { loadStats() }) { v.save(brain = b) } },
        onCliIdle = { m -> save { v.save(cliIdleMinutes = m) } },
        onScreenClose = { sec -> save { v.save(screenCloseSeconds = sec) } },
        onLimits = { l, done -> save("Limits saved", done) { v.save(monthlyLimitUsd = l.claudeUsd, billingDay = l.claudeDay, deepgramLimitUsd = l.deepgramUsd, deepgramBillingDay = l.deepgramDay) } },
        onPause = { ms -> save { v.save(pauseMs = ms) } },
        onRate = { x -> save { v.save(speechRate = x) } },
        onVolume = { n -> save { v.save(volume = n) } },
        onAdminMode = { on -> save { v.save(adminMode = on) } },
        onAway = { on ->
            ui.server?.away?.let { a -> save { v.saveAway(on, a.allow) } }
        },
        onAwayClass = { id, on ->
            ui.server?.away?.let { a -> save { v.saveAway(a.on, if (on) (a.allow + id).distinct() else a.allow - id) } }
        },
        onAwayStop = {
            ui = ui.copy(busy = true)
            scope.launch {
                try {
                    val r = v.stopAway()
                    ui = (r.settings?.let { withServer(it) } ?: ui.copy(server = ui.server?.copy(away = ui.server?.away?.copy(on = false)))).copy(busy = false)
                    say("Stopped: ${r.wakeupsPaused} wake-ups and ${r.jobsPaused} jobs paused")
                    loadWakeups()
                } catch (e: Exception) { ui = ui.copy(busy = false); say(e.message ?: "Could not stop", true) }
            }
        },
        onWakeupSwitch = { id, on -> changeWakeup(id, if (on) "enable" else "disable") },
        speaker = SpeakerEvents(
            onStart = { HeyCrundi.training(true); spk { Enrolment.start(it) } },
            onRecord = { if (rec[0] != null) stopRecording() else if (ui.speaker?.busy != true) startRecording() },
            onFinish = {
                val words = ui.speaker?.words == true
                spk { it.copy(busy = true) }
                scope.launch {
                    try {
                        if (words) {
                            val st = v.finishWords()
                            spk { it.copy(status = st) }
                            endEnrol("Cru knows your short replies now", false)
                            loadSpeaker()
                            return@launch
                        }
                        val st = v.finishEnrol()
                        spk { it.copy(status = (it.status ?: st).copy(enrolled = st.enrolled || st.phrases > 0, phrases = st.phrases, seconds = st.seconds, enrolledAt = st.enrolledAt ?: it.status?.enrolledAt, shortWords = st.shortWords ?: it.status?.shortWords, wordPrompts = st.wordPrompts.ifEmpty { it.status?.wordPrompts.orEmpty() })) }
                        // Then the short replies, if this server takes them (optional: Not now ends it).
                        if (ui.speaker?.let { Enrolment.offerWords(it) } == true) {
                            spk { Enrolment.startWords(it, "Cru knows your voice now. Next, if you like, the short replies: a bare yes or no is then known to be you.") }
                            loadSpeaker()
                        } else {
                            endEnrol("Cru knows your voice now", false)
                            loadSpeaker()
                        }
                    } catch (e: Exception) { spk { it.copy(busy = false, msg = e.message ?: "Not saved", bad = true) } }
                }
            },
            onCancel = { endEnrol("", false) },
            onWords = { HeyCrundi.training(true); spk { Enrolment.startWords(it) } },
            onSkip = { spk { Enrolment.skip(it) } },
            onForget = {
                scope.launch {
                    try { v.forgetSpeaker(); spk { it.copy(msg = "", bad = false) }; loadSpeaker() }
                    catch (e: Exception) { spk { it.copy(msg = errorOrUnsupported(e), bad = true) } }
                }
            },
            onOwnerOnly = { on ->
                scope.launch {
                    try { v.save(ownerOnly = on); spk { it.copy(status = it.status?.copy(ownerOnly = on)) } }
                    catch (e: Exception) { say(e.message ?: "Not saved", true) }
                }
            },
        ),
        onWakeupDelete = { id -> changeWakeup(id, "delete") },
        onKeys = { typed, done -> save("Keys saved", done) { v.saveKeys(typed) } },
        onReset = { scope.launch { runCatching { v.reset() }.onSuccess { say("Cru starts a fresh conversation") }.onFailure { say(it.message ?: "Could not reset", true) } } },
        onMemorySave = { path, text, done ->
            scope.launch {
                memory { it.copy(saving = true, saveError = null) }
                try { v.saveMemory(path, text); memory { it.copy(saving = false) }; done(); loadMemory() }
                catch (e: Exception) { memory { it.copy(saving = false, saveError = errorOrUnsupported(e)) } }
            }
        },
        onMemoryOpen = { memory { it.copy(saveError = null) } },
        onMemoryQuery = { q ->
            memory { it.copy(query = q) }
            search?.cancel()
            if (q.isBlank()) memory { it.copy(hits = null, searching = false) }
            else search = scope.launch {
                delay(350)
                memory { it.copy(searching = true) }
                val hits = runCatching { v.searchMemory(q.trim()) }.getOrElse { e -> say(e.message ?: "Search failed", true); emptyList() }
                memory { it.copy(hits = hits, searching = false) }
            }
        },
        onDevice = { ctx.startActivity(android.content.Intent(ctx, VoiceSettingsActivity::class.java)) },
        onRetry = { ui = ui.copy(error = ""); seq++ },
    ))
}

private fun Note(text: String, error: Boolean) = Actions.Note(text, error)

/** [choosing]: the voices open at first; [file]: that notebook file open (pictures). */
@Composable
fun CruSettingsScreen(ui: CruSettingsUi, note: Actions.Note? = null, ev: CruSettingsEvents = CruSettingsEvents(), choosing: Boolean = false, file: String? = null) {
    var voices by rememberSaveable { mutableStateOf(choosing) }
    var q by remember { mutableStateOf<SettingsQuestion?>(null) }
    // The keys and limits typed so far: choosing a voice does not take them away.
    val typed = remember { mutableStateOf(emptyMap<String, String>()) }
    val limits = remember { mutableStateOf(emptyMap<String, String>()) }
    BackHandler(enabled = voices) { voices = false }
    val s = ui.server
    if (voices && s != null) {
        SettingsPageFrame(SettingsPage.Voice, note, ev.onCloseNote, { voices = false }, title = "Voice", up = true) { VoicesPage(ui, s, ev) }
        return
    }
    SettingsPageFrame(SettingsPage.Voice, note, ev.onCloseNote, ev.onBack) {
        val load = when { ui.error.isNotEmpty() -> Load.Failed(ui.error); s == null -> Load.Loading; else -> Load.Ready(s) }
        SettingsLoaded(load, "the voice assistant", ev.onRetry, SettingsPage.Voice.icon) { v ->
            val given = typed.value.any { it.value.isNotBlank() } || limits.value.any { (k, t) -> t != v.limitText(k) }
            if (!given && ui.speaker?.active == true) SettingsUnsaved(true, "The recording is not finished.") else SettingsUnsaved(given)
            SettingsColumn {
                BrainPart(ui, v, ev)
                VoicePart(ui, v, ev) { voices = true }
                ui.speaker?.let { SpeakerPart(it, ev.speaker, ui.now) { x -> q = x } }
                MayPart(v, ui.busy, ev) { q = it }
                LimitsPart(v, limits, ui.busy, ev)
                KeysPart(v, typed, ui.busy, ev)
                ui.wakeups?.let { w -> WakeupsPart(w, ui.now, ev) { q = it } }
                MemoryPart(ui, ev, file)
                SettingsPart("On this device") { SettingsCard { DsSettingRow("Voice assistant on this phone", onClick = ev.onDevice) } }
            }
        }
    }
    SettingsAsk(q) { q = null }
}

@Composable
private fun BrainPart(ui: CruSettingsUi, s: VoiceSettings, ev: CruSettingsEvents) = SettingsPart("Brain") {
    SettingsCard {
        if (s.brain.isNotEmpty()) SettingsPickRow("Brain", s.brain, CruWords.BRAINS, ev.onBrain, desc = "Each keeps a conversation of its own.")
        SettingsPickRow("Model", s.model, s.models.map { it.id to it.label }, ev.onModel, desc = "From the next conversation.")
        if (s.effort.isNotEmpty() && s.efforts.isNotEmpty()) {
            val takes = s.models.firstOrNull { it.id == s.model }?.efforts?.takeIf { it.isNotEmpty() } ?: s.efforts
            SettingsPickRow("Effort", s.effort, takes.map { it to CruWords.effort(it) }, ev.onEffort, desc = "Lower is quicker and costs less. From the next answer.")
        }
        if (s.brain.isNotEmpty() && s.cliIdleMinutes > 0) SettingsPickRow(
            "Stop Claude Code after", s.cliIdleMinutes.toString(), withNow(CruWords.IDLES, s.cliIdleMinutes).map { it.toString() to "$it minutes idle" }, { ev.onCliIdle(it.toInt()) },
            desc = "Your next message starts it again, in the same conversation.",
        )
    }
    val rows = ui.stats?.stats.orEmpty()
    if (s.brain.isNotEmpty() && rows.isNotEmpty()) {
        SettingsCard {
            for (g in rows) {
                val model = (s.models.firstOrNull { it.id == g.model }?.label ?: g.model).removePrefix("Claude ")
                DsSettingRow(
                    (if (g.brain == "claude-code") "Claude Code" else "Claude API") + ", " + model,
                    desc = "${g.turns} turn" + (if (g.turns == 1) "" else "s") + (if (g.failed > 0) ", ${g.failed} failed" else "") + ", up to ${secs(g.p90Ms)}, ${Math.round(g.cacheReadShare * 100)}% cached",
                    value = secs(g.medianMs) + ", $" + "%.4f".format(Locale.US, g.costPerTurnUsd),
                )
            }
        }
        SettingsWords("The median turn and what one costs. Claude Code’s are list prices, to compare: your subscription pays them.")
    }
}

private fun secs(ms: Double) = "%.1f s".format(Locale.US, ms / 1000.0)

private fun voiceName(ui: CruSettingsUi, s: VoiceSettings) = if (s.ttsVoice.isEmpty()) CruWords.DEVICE_VOICE else ui.deepgram.firstOrNull { it.model == s.ttsVoice }?.name ?: s.ttsVoice

@Composable
private fun VoicePart(ui: CruSettingsUi, s: VoiceSettings, ev: CruSettingsEvents, onChoose: () -> Unit) = SettingsPart("Voice") {
    SettingsCard {
        DsSettingRow("Voice", value = voiceName(ui, s), onClick = onChoose)
        SettingsPickRow("Talking speed", CruWords.number(s.speechRate), withNow(CruWords.SPEEDS, s.speechRate).map { CruWords.number(it) to CruWords.speed(it) }, { ev.onRate(it.toDouble()) })
        if (VoiceApi.VOLUME in ui.caps) SettingsPickRow("Volume", s.volume.toString(), withNow(CruWords.VOLUMES, s.volume).map { it.toString() to "$it%" }, { ev.onVolume(it.toInt()) }, desc = "On every device. Or say louder or quieter.")
        SettingsPickRow("Pause before sending", s.pauseMs.toString(), withNow(CruWords.PAUSES, s.pauseMs).map { it.toString() to CruWords.seconds(it) }, { ev.onPause(it.toInt()) }, desc = "How long you may stop to think.")
        if (s.screenCloseSeconds > 0) SettingsPickRow(
            "Close the voice screen after", s.screenCloseSeconds.toString(), withNow(CruWords.CLOSES, s.screenCloseSeconds).map { it.toString() to CruWords.silence(it) + " of silence" }, { ev.onScreenClose(it.toInt()) }, desc = "Hey Cru opens it again.",
        )
    }
}

/** Every voice, with Hear and Use: a step further in, so the page itself stays short. */
@Composable
private fun VoicesPage(ui: CruSettingsUi, s: VoiceSettings, ev: CruSettingsEvents) {
    var british by rememberSaveable { mutableStateOf(true) }
    var male by rememberSaveable { mutableStateOf(false) }
    SettingsColumn {
        SettingsPart(note = if (s.deepgramKeySet) null else "Cru’s own voices need a Deepgram key, under Keys.") {
            if (s.deepgramKeySet) Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S4)) {
                DsCheckbox(british, { british = it }, label = "British")
                DsCheckbox(male, { male = it }, label = "Male")
            }
            val fit = if (s.deepgramKeySet) CruWords.voices(ui.deepgram, british, male) else emptyList()
            SettingsCard {
                DsSettingRow("The device’s own voice", desc = "Costs nothing. Sounds different on each device.") { UseVoice("", s, ui.busy, ev) }
                for (v in fit) DsSettingRow(v.name, desc = listOf(v.accent.ifEmpty { "accent not listed" }, v.gender).filter { it.isNotEmpty() }.joinToString(", ")) { UseVoice(v.model, s, ui.busy, ev) }
            }
            if (s.deepgramKeySet && fit.isEmpty()) { if (ui.voicesRead) DsEmpty("No voice is both", icon = "search", fill = false) else DsLoading(fill = false) }
        }
    }
}

@Composable
private fun UseVoice(id: String, s: VoiceSettings, busy: Boolean, ev: CruSettingsEvents) = Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
    if (id.isNotEmpty()) DsButton("Hear", { ev.onHear(id) }, small = true, icon = "play")
    DsButton(if (s.ttsVoice == id) "In use" else "Use", { ev.onVoice(id) }, small = true, enabled = s.ttsVoice != id && !busy)
}

/** Admin mode, what Cru may do on its own, and Stop everything. An older server has neither. */
@Composable
private fun MayPart(s: VoiceSettings, busy: Boolean, ev: CruSettingsEvents, onAsk: (SettingsQuestion) -> Unit) {
    val away = s.away?.takeIf { s.awayClasses.isNotEmpty() }
    if (s.adminCapable == null && away == null) return
    SettingsPart("What Cru may do") {
        SettingsCard {
            s.adminCapable?.let { capable ->
                DsSettingSwitch(
                    "Admin mode", s.adminMode, ev.onAdminMode, enabled = !busy && (capable || s.adminMode),
                    desc = if (capable) "Any command on this server as the Crundi user, without asking, also on its own. Every command is logged. A spoken one only in your voice." else "Needs Sonnet or above: choose another model first.",
                )
            }
            if (away != null) AwayRows(away, s.awayClasses, busy, ev, onAsk)
        }
    }
}

@Composable
private fun AwayRows(a: VoiceAway, classes: List<AwayClass>, busy: Boolean, ev: CruSettingsEvents, onAsk: (SettingsQuestion) -> Unit) {
    DsSettingSwitch("On its own", a.on, ev.onAway, desc = "With nobody talking to it (a wake-up, a job it took on), Cru may do what is on below without asking. The rest comes to your phone.", enabled = !busy)
    for (c in classes) DsSettingSwitch(c.label.ifEmpty { c.id }, c.id in a.allow, { ev.onAwayClass(c.id, it) }, enabled = a.on && !busy, inset = true)
    DsSettingRow("Stop everything", desc = "Switches this off, pauses every ticker, trigger and job of Cru’s, and drops its questions.") {
        DsButton("Stop", {
            onAsk(question("Stop everything Cru does on its own?", "Its tickers, triggers and jobs pause until they are switched on again.", "Stop everything", danger = true, icon = "stop", onYes = ev.onAwayStop))
        }, icon = "stop", variant = DsButtonVariant.Danger, enabled = !busy)
    }
}

private const val LIM_CLAUDE = "claude"
private const val LIM_CLAUDE_DAY = "claudeDay"
private const val LIM_DEEPGRAM = "deepgram"
private const val LIM_DEEPGRAM_DAY = "deepgramDay"

/** A limit as its field shows it before anything is typed. */
private fun VoiceSettings.limitText(k: String): String = when (k) {
    LIM_CLAUDE -> CruWords.limitField(monthlyLimitUsd)
    LIM_CLAUDE_DAY -> billingDay.toString()
    LIM_DEEPGRAM -> CruWords.limitField(deepgramLimitUsd)
    else -> deepgramBillingDay.toString()
}

@Composable
private fun LimitsPart(s: VoiceSettings, text: MutableState<Map<String, String>>, busy: Boolean, ev: CruSettingsEvents) {
    var typed by text
    fun now(k: String) = typed[k] ?: s.limitText(k)
    val put = { k: String -> { t: String -> typed = typed + (k to t) } }
    val claude = now(LIM_CLAUDE); val claudeDay = now(LIM_CLAUDE_DAY); val deepgram = now(LIM_DEEPGRAM); val deepgramDay = now(LIM_DEEPGRAM_DAY)
    var tried by remember { mutableStateOf(false) }
    val money = { t: String -> if (!tried || CruWords.limitOf(t) != null) null else "Enter a number" }
    val day = { t: String -> if (!tried || (t.toIntOrNull() ?: 0) in 1..31) null else "1 to 31" }
    val again = { d: String -> if (d.isEmpty()) "" else ", starts again ${spendDay(d)}" }
    val sp = s.spend
    SettingsPart("Spending limits") {
        val reached = listOfNotNull(if (s.limitReached) "the Claude API" else null, if (s.deepgramLimitReached) "Deepgram" else null).joinToString(" and ")
        if (reached.isNotEmpty()) DsAlertLine(DsAlertTone.Warn, "This month’s limit of $reached is reached")
        SettingsCard {
            SettingsNumberRow("Claude API limit", claude, put(LIM_CLAUDE), "$ a month", desc = "${CruWords.money(sp.claudeUsd)} used, ${sp.turns} requests${again(s.nextReset)}. At the limit Cru stops answering through the API.", error = money(claude), decimal = true, placeholder = "No limit")
            if (s.periodStart.isNotEmpty()) SettingsNumberRow("Claude API billing day", claudeDay, put(LIM_CLAUDE_DAY), "", error = day(claudeDay))
            SettingsNumberRow("Deepgram limit", deepgram, put(LIM_DEEPGRAM), "$ a month", desc = "${CruWords.money(sp.deepgramUsd)} used${again(s.deepgramNextReset)}. At the limit the device listens and talks by itself.", error = money(deepgram), decimal = true, placeholder = "No limit")
            if (s.deepgramNextReset.isNotEmpty()) SettingsNumberRow("Deepgram billing day", deepgramDay, put(LIM_DEEPGRAM_DAY), "", error = day(deepgramDay))
        }
        SaveEnd("Save limits", busy) {
            tried = true
            val c = CruWords.limitOf(claude); val d = CruWords.limitOf(deepgram); val cd = claudeDay.toIntOrNull(); val dd = deepgramDay.toIntOrNull()
            if (c != null && d != null && cd in 1..31 && dd in 1..31) ev.onLimits(CruLimits(c, cd!!, d, dd!!)) { typed = emptyMap() }
        }
    }
}

@Composable
private fun SaveEnd(text: String, busy: Boolean, onSave: () -> Unit) = Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) { DsButton(text, onSave, enabled = !busy) }

/** The keys live on the server and never come back: a field is empty, and left empty keeps its key. */
@Composable
private fun KeysPart(s: VoiceSettings, text: MutableState<Map<String, String>>, busy: Boolean, ev: CruSettingsEvents) {
    var typed by text
    val keys = listOfNotNull(
        Triple("anthropicKey", "Claude API key", s.anthropicKeySet) to null,
        Triple("deepgramKey", "Deepgram key", s.deepgramKeySet) to "Listening and speaking.",
        s.anthropicAdminKeySet?.let { Triple("anthropicAdminKey", "Anthropic Admin key", it) to "Optional: only to show what the whole account used." },
    )
    SettingsPart("Keys") {
        SettingsCard {
            for ((k, desc) in keys) SettingsTextRow(
                k.second, typed[k.first].orEmpty(), { typed = typed + (k.first to it) }, desc = desc, placeholder = if (k.third) "Set. Leave empty to keep it" else "Not set", stack = true, secret = true,
            )
        }
        val given = typed.mapValues { it.value.trim() }.filterValues { it.isNotEmpty() }
        SaveEnd("Save keys", busy || given.isEmpty()) { ev.onKeys(given) { typed = emptyMap() } }
    }
}

@Composable
private fun WakeupsPart(w: WakeupsUi, now: Long, ev: CruSettingsEvents, onAsk: (SettingsQuestion) -> Unit) = SettingsPart("Tickers and triggers") {
    val got = w.loaded
    if (got == null) { if (w.error.isEmpty()) DsLoading(fill = false) else SettingsWords(w.error); return@SettingsPart }
    val all = got.tickers + got.triggers
    if (all.isEmpty()) DsEmpty("Nothing wakes Cru by itself", icon = "zap", body = "Try: Cru, wake me with a briefing at half seven on weekdays.", fill = false)
    else SettingsCard { for (x in all) WakeRow(x, x.id !in w.busy, now, ev, onAsk) }
    SettingsWords("A ticker repeats on a schedule, a trigger fires when something happens. Ask Cru to add one. At most ${got.limits.perHour} an hour (${got.limits.firedLastHour} in the last one), and none once a spending limit is reached.")
}

@Composable
private fun WakeRow(x: WakeItem, able: Boolean, now: Long, ev: CruSettingsEvents, onAsk: (SettingsQuestion) -> Unit) {
    val name = x.name.ifEmpty { x.id }
    val desc = listOf(
        x.summary, x.purpose,
        "Last woke Cru " + (if (x.lastFiredAt > 0) SettingsWhen.at(x.lastFiredAt, now) else "never") + (if (x.fires > 0) ", ${x.fires} in all" else "") + (if (x.builtin) ". Built in." else ". Made by " + if (x.createdBy == "owner") "you." else "Cru."),
    ).filter { it.isNotEmpty() }.joinToString(" · ")
    val flip = { on: Boolean -> ev.onWakeupSwitch(x.id, on) }
    // The built-in heartbeat can be switched off, never deleted (the server refuses).
    if (x.builtin) DsSettingSwitch(name, x.enabled, flip, desc = desc, enabled = able)
    else DsSettingRow(name, desc = desc, enabled = able) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsIconButton("trash", "Delete $name", { onAsk(question("Delete $name?", "Cru can make it again if you ask.", "Delete", danger = true, icon = "trash") { ev.onWakeupDelete(x.id) }) }, row = true)
            DsSwitch(x.enabled, flip, name)
        }
    }
}

/** A fresh conversation, the search of what was said, and the notebook. */
@Composable
private fun MemoryPart(ui: CruSettingsUi, ev: CruSettingsEvents, file: String?) {
    val m = ui.memory
    var open by remember { mutableStateOf(file) }
    SettingsPart("Memory") {
        SettingsCard {
            DsSettingRow("Fresh conversation", desc = if (m != null) "Nothing is lost: the search below still finds every earlier turn." else null) { DsButton("Start one", ev.onReset) }
        }
        if (m == null) return@SettingsPart
        DsSmallField(m.query, ev.onMemoryQuery, Modifier.fillMaxWidth(), placeholder = "Search what was said before", leading = "search", height = dsFieldHeight())
        m.hits?.let { hits ->
            if (hits.isEmpty()) { if (!m.searching) DsEmpty("Nothing matches “${m.query.trim()}”", icon = "search", fill = false) }
            else SettingsCard { for (h in hits) DsSettingRow(listOf(h.kind.ifEmpty { "memory" }, SettingsWhen.at(SettingsWhen.ms(h.at), ui.now)).filter { it.isNotEmpty() }.joinToString(", "), desc = h.text.take(400)) }
        }
        val got = m.loaded
        when {
            m.error.isNotEmpty() -> SettingsWords(m.error)
            got == null -> DsLoading(fill = false)
            else -> {
                if (got.files.isNotEmpty()) SettingsCard {
                    for (f in got.files) {
                        val lines = f.text.lines().count { it.isNotBlank() }
                        DsSettingRow(f.path, value = "$lines line" + (if (lines == 1) "" else "s"), onClick = { ev.onMemoryOpen(); open = f.path })
                    }
                }
                SettingsWords((if (got.files.isEmpty()) "Nothing in the notebook yet. " else "") + "${got.entries} things remembered. Meaning search: ${got.meaning.ifEmpty { "off" }}.")
            }
        }
        got?.files?.firstOrNull { it.path == open }?.let { f -> MemoryForm(f, m, ev) { open = null } }
    }
}

@Composable
private fun MemoryForm(f: MemoryFile, m: MemoryUi, ev: CruSettingsEvents, onGone: () -> Unit) {
    var text by rememberSaveable(f.path) { mutableStateOf(f.text) }
    SettingsForm(f.path, "Save", { ev.onMemorySave(f.path, text, onGone) }, onGone, m.saving, m.saveError, intro = "What Cru keeps for good. Empty it to have Cru forget it.") {
        DsTextArea(text, { text = it }, Modifier.fillMaxWidth(), minLines = 8, maxLines = 16, mono = true)
    }
}
