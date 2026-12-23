package mv.obitech.crundi.voice

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.Role
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsPageBar
import mv.obitech.crundi.ui.ds.DsSpinner
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType
import mv.obitech.crundi.ui.theme.CrundiTheme
import kotlin.math.sqrt

/** One of the five recordings. */
enum class Take { Empty, Good, Redo }

/** What the "Hey Cru" training screen shows. */
data class TrainUi(
    val takes: List<Take> = List(CruWake.SAMPLES_NEEDED) { Take.Empty },
    /** The recording being asked for now (0-based), or -1 when none is (all good, or setting up). */
    val current: Int = 0,
    val recording: Boolean = false,
    /** Setting up from the five: the spotter runs over each, several seconds. */
    val working: Boolean = false,
    /** Trained, and when ("6 Nov"). */
    val doneOn: String = "",
    /** The line under the button: what was wrong, what to do next. */
    val message: String = "",
    val messageBad: Boolean = false,
    /** Trying it after training: listening for a few seconds. */
    val trying: Boolean = false,
    val tryResult: String = "",
    val tryGood: Boolean = false,
    /** This phone can't run the spotter. */
    val unsupported: Boolean = false,
)

class TrainEvents(
    val onBack: () -> Unit = {},
    val onRecord: () -> Unit = {},
    val onTry: () -> Unit = {},
    val onAgain: () -> Unit = {},
)

/**
 * "Hey Cru" is trained before it can listen (the owner's own voice, five
 * times; see [CruWake]). Recording takes the microphone from the wake word
 * ([HeyCrundi.training]) and gives it back after.
 */
class WakeTrainActivity : ComponentActivity() {
    private var ui by mutableStateOf(TrainUi())
    private var level by mutableStateOf(0f)
    private val clips = arrayOfNulls<FloatArray>(CruWake.SAMPLES_NEEDED)
    private var job: Job? = null
    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok -> if (ok) record() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (!WakeWordEngine.supported(this)) ui = ui.copy(unsupported = true, current = -1)
        setContent {
            CrundiTheme {
                WakeTrainScreen(ui, { level }, TrainEvents(
                    onBack = { finish() },
                    onRecord = { if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) record() else askMic.launch(Manifest.permission.RECORD_AUDIO) },
                    onTry = { tryIt() },
                    onAgain = { clips.fill(null); ui = TrainUi() },
                ))
            }
        }
    }

    override fun onStart() { super.onStart(); HeyCrundi.training(true) }

    override fun onStop() {
        job?.cancel(); job = null
        if (ui.recording || ui.trying) ui = ui.copy(recording = false, trying = false)
        HeyCrundi.training(false)
        super.onStop()
    }

    /** One take: up to three seconds, ended early by a short quiet after the words. */
    private fun record() {
        val i = ui.current
        if (i < 0 || ui.recording || ui.working) return
        ui = ui.copy(recording = true, message = "Say \"Hey Cru\"", messageBad = false)
        job = lifecycleScope.launch {
            val audio = withContext(Dispatchers.IO) { capture(3.0, stopOnQuiet = true) }
            level = 0f
            if (audio == null) { ui = ui.copy(recording = false, message = "The microphone could not be opened. Is another app using it?", messageBad = true); return@launch }
            when (val c = CruWake.checkSample(audio)) {
                is CruWake.Sample.Bad -> ui = ui.copy(recording = false, takes = ui.takes.set(i, Take.Redo), message = c.why, messageBad = true)
                is CruWake.Sample.Ok -> {
                    clips[i] = audio
                    val takes = ui.takes.set(i, Take.Good)
                    val next = takes.indexOfFirst { it != Take.Good }
                    ui = ui.copy(recording = false, takes = takes, current = next, message = if (next >= 0) "Good. Again, as you would normally say it." else "", messageBad = false)
                    if (next < 0) train()
                }
            }
        }
    }

    private fun train() {
        val engine = HeyCrundi.engineForTraining() ?: run { ui = ui.copy(unsupported = true); return }
        ui = ui.copy(working = true, current = -1, message = "Setting up from your voice…")
        lifecycleScope.launch {
            val now = java.time.Instant.now().toString()
            val r = withContext(Dispatchers.Default) { CruWake.train(clips.map { it!! }, now) { line, clip -> engine.hears(line, clip) } }
            when (r) {
                is CruWake.Trained.Ok -> {
                    // The owner's voice from the same takes (WakeVoice): the model fetched once.
                    ui = ui.copy(message = "Learning your voice…")
                    val voice = withContext(Dispatchers.IO) { ownerVoice(clips.map { it!! }) }
                    val profile = if (voice != null) r.profile.copy(voice = voice) else r.profile
                    WakeProfiles.save(this@WakeTrainActivity, profile)
                    HeyCrundi.profileChanged()
                    ui = ui.copy(working = false, doneOn = day(now), message = if (voice != null) "Only your voice wakes Cru." else "Hey Cru works, for any voice: the voice check could not be set up (no connection?). Train again to add it.", messageBad = voice == null)
                }
                is CruWake.Trained.Redo -> {
                    var takes = ui.takes
                    for (k in r.which) { takes = takes.set(k, Take.Redo); clips[k] = null }
                    ui = ui.copy(working = false, takes = takes, current = takes.indexOfFirst { it != Take.Good }, message = r.why, messageBad = true)
                }
            }
        }
    }

    /** The owner's takes as his voice (WakeVoice), or null when the model can't be had or run. */
    private fun ownerVoice(takes: List<FloatArray>): WakeVoiceData? {
        val model = WakeVoice.ensure(this) ?: return null
        val ex = WakeVoice.Extractor.load(model) ?: return null
        try {
            val embs = takes.mapNotNull { t -> (CruWake.checkSample(t) as? CruWake.Sample.Ok)?.clip?.let { ex.embed(it) } }
            return if (embs.size >= WakeVoice.K) WakeVoice.enrol(embs).takeIf { it.valid() } else null
        } finally { ex.release() }
    }

    /** After training: listen for five seconds with the new profile and say what it made of it. */
    private fun tryIt() {
        val engine = HeyCrundi.engineForTraining() ?: return
        val profile = WakeProfiles.get(this) ?: return
        if (ui.trying) return
        ui = ui.copy(trying = true, tryResult = "Say \"Hey Cru\"…", tryGood = false)
        job = lifecycleScope.launch {
            val audio = withContext(Dispatchers.IO) { capture(5.0, stopOnQuiet = false) }
            level = 0f
            if (audio == null) { ui = ui.copy(trying = false, tryResult = "The microphone could not be opened.", tryGood = false); return@launch }
            // Exactly as listening judges it: each burst on its own, then the model.
            val verdict = withContext(Dispatchers.Default) { profile.judge(audio) { line, clip -> engine.hears(line, clip) } }
            ui = when {
                verdict == null -> ui.copy(trying = false, tryResult = "It didn't hear \"Hey Cru\". Try again, or train again if it keeps missing.", tryGood = false)
                verdict.ok -> ui.copy(trying = false, tryResult = "Heard you. That would wake Cru.", tryGood = true)
                else -> ui.copy(trying = false, tryResult = "It heard \"Hey Cru\", but not quite like your recordings, so it wouldn't wake. Train again in the room you'll use it in.", tryGood = false)
            }
        }
    }

    /** Up to [seconds] of 16 kHz mono; with [stopOnQuiet], ends 0.7 s after the words do. Null without a microphone. */
    @SuppressLint("MissingPermission")
    private suspend fun capture(seconds: Double, stopOnQuiet: Boolean): FloatArray? {
        val rate = CruWake.RATE
        // As a phone call hears it, the same as listening (WakeWord.kt CallMic).
        val mic = CallMic.open(rate) ?: return null
        val rec = mic.rec
        val out = FloatArray((rate * seconds).toInt())
        var n = 0
        try {
            rec.startRecording()
            val buf = ShortArray(rate / 20)
            var spoke = false; var quietMs = 0; var noise = 0.004
            while (n < out.size && kotlinx.coroutines.currentCoroutineContext().isActive) {
                val got = rec.read(buf, 0, buf.size)
                if (got <= 0) break
                var s = 0.0
                for (i in 0 until got) { val x = buf[i] / 32768f; if (n < out.size) out[n++] = x; s += x * x }
                val rms = sqrt(s / got)
                level = MicStream.level(rms * 32768.0).coerceIn(0f, 1f)
                if (n < rate / 4) noise = maxOf(noise, rms)
                if (rms > maxOf(0.02, noise * 4)) { spoke = true; quietMs = 0 } else if (spoke) quietMs += got * 1000 / rate
                if (stopOnQuiet && spoke && quietMs >= 700) break
            }
        } catch (e: Exception) {
            return null
        } finally {
            mic.release()
        }
        return out.copyOf(n)
    }

    private fun day(iso: String) = runCatching {
        java.time.format.DateTimeFormatter.ofPattern("d MMM").format(java.time.Instant.parse(iso).atZone(java.time.ZoneId.systemDefault()))
    }.getOrDefault("")
}

private fun <T> List<T>.set(i: Int, v: T): List<T> = toMutableList().also { it[i] = v }

/** The training screen's sizes. */
private object TrainDimens {
    val Column = 420.dp
    val Dot = 16.dp
    val DotNow = 20.dp
    val Ring = 1.5.dp
    val Stage = 148.dp
    val Record = 96.dp
    val RecordIcon = 32.dp
    val Mark = 72.dp
}

@Composable
fun WakeTrainScreen(ui: TrainUi, level: () -> Float, ev: TrainEvents) = DsTheme {
    Column(Modifier.fillMaxSize().background(DsColors.Bg0).safeDrawingPadding()) {
        DsPageBar("Train Hey Cru", onBack = ev.onBack)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = DsDimens.S4, vertical = DsDimens.S6), horizontalAlignment = Alignment.CenterHorizontally) {
            Column(Modifier.widthIn(max = TrainDimens.Column).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                if (ui.unsupported) DsEmpty("This phone cannot run the wake word", icon = "mic", body = "Its processor is not one this build of Crundi has the engine for.", fill = false)
                else Training(ui, level, ev)
            }
        }
    }
}

@Composable
private fun ColumnScope.Training(ui: TrainUi, level: () -> Float, ev: TrainEvents) {
    val done = ui.doneOn.isNotEmpty()
    Text(if (done) "Cru knows your voice" else "Say \"Hey Cru\" five times", style = DsType.PageTitle, textAlign = TextAlign.Center)
    Text(
        if (done) "Trained ${ui.doneOn}. Turn on \"Hey Cru\" in Voice assistant settings, and it will listen for you."
        else "The way you'll call Cru, in the room you'll use it in. It learns how you say it, so it wakes for you and not for the television. The recordings stay on this phone.",
        style = DsType.Body.copy(color = DsColors.T2), textAlign = TextAlign.Center, modifier = Modifier.padding(top = DsDimens.S2),
    )
    Spacer(Modifier.height(DsDimens.S6))
    Takes(ui)
    Spacer(Modifier.height(DsDimens.S6))
    if (!done) {
        RecordButton(ui, level, ev.onRecord)
        val words = when {
            ui.working -> ui.message.ifEmpty { "Setting up from your voice…" }
            ui.recording -> "Listening…"
            ui.message.isNotEmpty() -> ui.message
            else -> "Tap, then say \"Hey Cru\" (${ui.current + 1} of ${CruWake.SAMPLES_NEEDED})"
        }
        Row(Modifier.padding(top = DsDimens.S4), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            if (ui.working) DsSpinner()
            Text(words, style = DsType.Body.copy(color = if (ui.messageBad && !ui.recording && !ui.working) DsColors.Warn else DsColors.T2), textAlign = TextAlign.Center)
        }
    } else {
        // The mark and "Cru" (the old wordmark is retired, D13).
        mv.obitech.crundi.ui.shell.RobotHead(size = TrainDimens.Mark)
        Text("Cru", style = DsType.Label, modifier = Modifier.padding(top = DsDimens.S2))
        if (ui.message.isNotEmpty()) Text(
            ui.message, style = DsType.Desc.copy(color = if (ui.messageBad) DsColors.Warn else DsColors.T2), textAlign = TextAlign.Center, modifier = Modifier.padding(top = DsDimens.S2),
        )
        Spacer(Modifier.height(DsDimens.S5))
        Row(horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsButton("Train again", ev.onAgain, enabled = !ui.trying, touch = true)
            DsButton(if (ui.trying) "Listening…" else "Try it", ev.onTry, variant = DsButtonVariant.Primary, icon = "mic", busy = ui.trying, touch = true)
        }
        if (ui.tryResult.isNotEmpty()) Text(
            ui.tryResult, style = DsType.Body.copy(color = if (ui.tryGood) DsColors.Ok else if (ui.trying) DsColors.T2 else DsColors.Warn),
            textAlign = TextAlign.Center, modifier = Modifier.padding(top = DsDimens.S3),
        )
    }
}

/** The five recordings: made, to make again, or still to make; the next one is ringed. */
@Composable
private fun Takes(ui: TrainUi) {
    Row(Modifier.height(TrainDimens.DotNow), horizontalArrangement = Arrangement.spacedBy(DsDimens.S3), verticalAlignment = Alignment.CenterVertically) {
        ui.takes.forEachIndexed { i, t ->
            val now = i == ui.current && !ui.working
            val (fill, ring) = when (t) {
                Take.Good -> DsColors.T1 to DsColors.T1
                Take.Redo -> DsColors.WarnDim to DsColors.Warn
                Take.Empty -> Color.Transparent to if (now) DsColors.T1 else DsColors.T3
            }
            Box(
                Modifier.size(if (now) TrainDimens.DotNow else TrainDimens.Dot).background(fill, CircleShape).border(TrainDimens.Ring, ring, CircleShape)
                    .semantics { contentDescription = "Recording ${i + 1}: " + when (t) { Take.Good -> "done"; Take.Redo -> "to record again"; Take.Empty -> "to do" } },
                contentAlignment = Alignment.Center,
            ) { if (t == Take.Good) DsIcon("check", size = DsDimens.TickIcon, tint = DsColors.Bg0) }
        }
    }
}

/** The big round button; while recording, and only then, the rings round it follow the voice. */
@Composable
private fun RecordButton(ui: TrainUi, level: () -> Float, onClick: () -> Unit) {
    val on = ui.recording
    val can = !on && !ui.working && ui.current >= 0
    val lvl by animateFloatAsState(if (on) level() else 0f, tween(90), label = "lvl")
    Box(Modifier.size(TrainDimens.Stage), contentAlignment = Alignment.Center) {
        if (on) Canvas(Modifier.fillMaxSize()) {
            val from = TrainDimens.Record.toPx() / 2f
            for (k in 1..3) drawCircle(DsColors.CruListen.copy(alpha = 0.5f - k * 0.12f), from + (size.minDimension / 2f - from) * (k / 3f) * (0.35f + 0.65f * lvl), style = Stroke(TrainDimens.Ring.toPx()))
        }
        Box(
            Modifier.size(TrainDimens.Record).alpha(if (can || on) 1f else DsDimens.DisabledAlpha).clip(CircleShape)
                .background(if (on) DsColors.CruListen else DsColors.T1)
                .clickable(enabled = can, onClickLabel = "Record", role = Role.Button, onClick = onClick)
                .semantics { contentDescription = "Record" },
            contentAlignment = Alignment.Center,
        ) { DsIcon("mic", size = TrainDimens.RecordIcon, tint = DsColors.Bg0) }
    }
}
