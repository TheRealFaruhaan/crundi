package mv.obitech.crundi.ui.widgets.native

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.MediaPlayer
import android.speech.tts.TextToSpeech
import java.io.File
import kotlin.math.PI
import kotlin.math.pow
import kotlin.math.sin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject

/*
 * Sound and speech (build spec 6, 4.5, the sound rules): a sound plays once, cut at 10 s; one sound plays per
 * widget at a time (a new one stops the last, an audio player's too); speech is Cru's voice when the host has
 * it, else the device's TextToSpeech. Nothing is drawn by a sound.
 *
 * The built-in set (chime, success, warning, error, tick) is made here from [SOUNDS], the web's table note for
 * note, on the web's gain envelope (the web makes them with Web Audio oscillators), so no sound file ships and
 * both clients sound the same. NativeWordsTest holds the table to the web file's.
 */
internal class NativeSound {
    var context: Context? = null
    private var track: AudioTrack? = null
    private var player: MediaPlayer? = null
    private var tts: TextToSpeech? = null
    /** Stops whatever this widget's audio player is playing (set by the player while it plays). */
    var stopPlayer: (() -> Unit)? = null

    /** A note of a built-in sound: [hz] from [at] seconds for [len] seconds, on a [wave] (sine, triangle or square). */
    data class Note(val hz: Double, val at: Double, val len: Double, val wave: String)

    companion object {
        const val RATE = 44_100

        /** The built-in sounds, note for note the web's SOUNDS table ([hertz, start s, length s, wave]); notes overlap where their starts do. */
        val SOUNDS: Map<String, List<Note>> = mapOf(
            "chime" to listOf(Note(880.0, 0.0, 0.35, "sine"), Note(1320.0, 0.12, 0.5, "sine")),
            "success" to listOf(Note(660.0, 0.0, 0.16, "sine"), Note(990.0, 0.14, 0.32, "sine")),
            "warning" to listOf(Note(440.0, 0.0, 0.18, "triangle"), Note(440.0, 0.26, 0.18, "triangle")),
            "error" to listOf(Note(330.0, 0.0, 0.22, "triangle"), Note(220.0, 0.2, 0.36, "triangle")),
            "tick" to listOf(Note(2000.0, 0.0, 0.03, "square")),
        )

        /** The web's gain envelope: from 0.0001 up to [PEAK] in [ATTACK] s, then down to 0.0001 at the note's end, both exponential. */
        const val PEAK = 0.25
        const val FLOOR = 0.0001
        const val ATTACK = 0.01
        /** The web starts each oscillator then stops it 20 ms after its note (at the floor's gain). */
        const val TAIL = 0.02

        /** A note's gain [t] seconds after its start, as Web Audio's exponentialRampToValueAtTime gives it. */
        fun gain(t: Double, len: Double): Double = when {
            t < 0 -> 0.0
            t <= ATTACK -> FLOOR * (PEAK / FLOOR).pow(t / ATTACK)
            t <= len -> PEAK * (FLOOR / PEAK).pow((t - ATTACK) / (len - ATTACK))
            t <= len + TAIL -> FLOOR
            else -> 0.0
        }

        /** One cycle of a wave at phase [p] (0 to 1), band-limited as Web Audio's oscillators are (odd harmonics under [nyquist] / [hz]). */
        fun wave(kind: String, p: Double, hz: Double, nyquist: Double = RATE / 2.0): Double {
            val x = 2 * PI * p
            return when (kind) {
                "square" -> { var sum = 0.0; var k = 1; while (k * hz < nyquist) { sum += sin(k * x) / k; k += 2 }; 4 / PI * sum }
                "triangle" -> { var sum = 0.0; var k = 1; var sign = 1.0; while (k * hz < nyquist) { sum += sign * sin(k * x) / (k * k); sign = -sign; k += 2 }; 8 / (PI * PI) * sum }
                else -> sin(x)
            }
        }

        /** A wave's peak over a cycle, so it is scaled to 1 as Web Audio's built-in waves are. */
        private fun peak(kind: String, hz: Double): Double = (0 until 2048).maxOf { kotlin.math.abs(wave(kind, it / 2048.0, hz)) }.takeIf { it > 0 } ?: 1.0

        private val made = HashMap<String, ShortArray>()

        /** The PCM of a built-in sound, 16-bit mono at [RATE]: its notes summed, each on the web's envelope. Made once. */
        fun pcm(name: String): ShortArray = synchronized(made) { made.getOrPut(name) { render(name) } }

        private fun render(name: String): ShortArray {
            val notes = SOUNDS[name] ?: return ShortArray(0)
            val end = notes.maxOf { it.at + it.len + TAIL }
            val n = (end * RATE).toInt() + 1
            val out = DoubleArray(n)
            for (note in notes) {
                val from = (note.at * RATE).toInt()
                val to = minOf(n, ((note.at + note.len + TAIL) * RATE).toInt() + 1)
                val k = 1.0 / peak(note.wave, note.hz)
                for (i in from until to) {
                    val t = i.toDouble() / RATE - note.at
                    out[i] += wave(note.wave, (note.hz * t) % 1.0, note.hz) * k * gain(t, note.len)
                }
            }
            return ShortArray(n) { (out[it].coerceIn(-1.0, 1.0) * Short.MAX_VALUE).toInt().toShort() }
        }
    }

    /** One sound a widget at a time: [stopper]'s player takes the widget's sound, stopping a sound action and any other player. */
    fun claim(stopper: () -> Unit) {
        val other = stopPlayer
        stopPlayer = null
        stop()
        if (other !== stopper) other?.invoke()
        stopPlayer = stopper
    }

    /** A player that has let go no longer holds the widget's sound. */
    fun drop(stopper: () -> Unit) { if (stopPlayer === stopper) stopPlayer = null }

    /** The copy of the sound file the player reads, deleted when it stops (deleteOnExit does nothing on Android). */
    private var tmp: File? = null

    fun stop() {
        track?.let { runCatching { it.stop(); it.release() } }
        track = null
        player?.let { runCatching { it.stop(); it.release() } }
        player = null
        tmp?.delete(); tmp = null
        stopPlayer?.invoke()
    }

    suspend fun play(rt: NativeRuntime, a: JsonObject, ctx: BindCtx) {
        stop()
        val max = ((a.n("maxSeconds")?.takeIf { it != 0.0 } ?: 10.0).coerceIn(0.1, 10.0) * 1000).toLong()
        val name = a.s("sound")
        if (name != null) { playTone(name, max); return }
        val src = NativeBind.evalText(a["src"], ctx).ifEmpty { a.s("src").orEmpty() }
        if (src.isEmpty()) return
        val ctxA = context ?: return
        val mp = MediaPlayer()
        player = mp
        runCatching {
            if (src.startsWith("https://")) mp.setDataSource(src)
            else {
                val bytes = rt.host.fetch(NativeMedia.filePath(src, ctx) ?: return)
                val f = withContext(Dispatchers.IO) { File.createTempFile("wsound", null, ctxA.cacheDir).apply { writeBytes(bytes) } }
                tmp = f
                mp.setDataSource(f.path)
            }
            mp.setOnPreparedListener { it.start() }
            mp.setOnCompletionListener { runCatching { it.release() }; if (player === it) { player = null; tmp?.delete(); tmp = null } }
            mp.prepareAsync()
            rt.scope?.launchDelayed(max) { if (player === mp) stop() }
        }
    }

    private fun playTone(name: String, maxMs: Long) {
        val pcm = pcm(name).let { it.copyOf(minOf(it.size, (RATE * maxMs / 1000).toInt())) }
        if (pcm.isEmpty()) return
        val t = runCatching {
            AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setBufferSizeInBytes(pcm.size * 2)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()
        }.getOrNull() ?: return
        t.write(pcm, 0, pcm.size)
        t.play()
        track = t
    }

    suspend fun speak(rt: NativeRuntime, text: String) {
        stop()
        if (runCatching { rt.host.speak(text) }.getOrDefault(false)) return
        val c = context ?: return
        val ready = tts
        if (ready != null) { ready.speak(text, TextToSpeech.QUEUE_FLUSH, null, "native-widget"); return }
        var made: TextToSpeech? = null
        made = TextToSpeech(c.applicationContext) { status -> if (status == TextToSpeech.SUCCESS) made?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "native-widget") }
        tts = made
    }

    /** The widget left the screen: nothing keeps playing or holding the speech engine. */
    fun release() {
        stop()
        tts?.let { runCatching { it.stop(); it.shutdown() } }
        tts = null
    }
}

private fun kotlinx.coroutines.CoroutineScope.launchDelayed(ms: Long, block: () -> Unit) {
    launch { kotlinx.coroutines.delay(ms); block() }
}
