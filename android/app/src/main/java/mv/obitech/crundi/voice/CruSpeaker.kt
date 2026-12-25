package mv.obitech.crundi.voice

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.sp
import mv.obitech.crundi.api.EnrolReply
import mv.obitech.crundi.api.SpeakerStatus
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIcon
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsMeterLine
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.operations.SettingsButtons
import mv.obitech.crundi.ui.operations.SettingsCard
import mv.obitech.crundi.ui.operations.SettingsPart
import mv.obitech.crundi.ui.operations.SettingsQuestion
import mv.obitech.crundi.ui.operations.SettingsWhen
import mv.obitech.crundi.ui.operations.SettingsWords
import mv.obitech.crundi.ui.operations.question
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/** One phrase read while enrolling: kept ([accepted]) or why not. */
data class EnrolResult(val n: Int, val accepted: Boolean, val seconds: Double, val consistency: Double?, val problem: String, val sayings: Int = 0, val likeYou: Double? = null)

/**
 * "Your voice" (capability "voice-speaker"): whether Cru knows the owner's
 * voice, and the enrolment under way: the phrase being read ([pos] of the
 * server's prompts), each phrase's result, recording now, a note.
 */
data class SpeakerUi(
    val status: SpeakerStatus? = null,
    val error: String = "",
    val active: Boolean = false,
    /** The short replies are being taught ([pos] of the status' wordPrompts), not the phrases. */
    val words: Boolean = false,
    /** The server takes short replies (capability "voice-short-words"). */
    val wordsOk: Boolean = false,
    val pos: Int = 0,
    val results: List<EnrolResult> = emptyList(),
    val recording: Boolean = false,
    /** The microphone's level while recording, 0..1. */
    val level: Float = 0f,
    val busy: Boolean = false,
    val msg: String = "",
    val bad: Boolean = false,
)

/** The enrolment's rules, with no Android in it (EnrolmentTest). */
object Enrolment {
    /** At most this long per phrase: the recording stops by itself. */
    const val MAX_SECONDS = 15
    const val RATE = MicStream.RATE

    /** Phrases kept so far. */
    fun kept(u: SpeakerUi) = u.results.count { it.accepted }

    /** The first phrase kept starts a fresh enrolment on the server (?restart=1). */
    fun restart(u: SpeakerUi) = u.results.none { it.accepted }

    /** Enough phrases for a profile, or short replies to save them. */
    fun canFinish(u: SpeakerUi) = kept(u) >= (if (u.words) u.status?.minWords ?: 5 else u.status?.minPhrases ?: 5)

    fun start(u: SpeakerUi) = u.copy(active = true, words = false, pos = 0, results = emptyList(), recording = false, busy = false, msg = "", bad = false)

    /** Teaching the short replies: after the phrases, or "Teach short replies" when already enrolled. */
    fun startWords(u: SpeakerUi, msg: String = "") = u.copy(active = true, words = true, pos = 0, results = emptyList(), recording = false, busy = false, msg = msg, bad = false)

    /** Offer the short replies once the phrases are saved. */
    fun offerWords(u: SpeakerUi) = u.wordsOk && u.status?.shortWords != null && u.status.wordPrompts.isNotEmpty()

    /** On to the next short reply without saying this one. */
    fun skip(u: SpeakerUi) = u.copy(pos = u.pos + 1, msg = "", bad = false)

    /** What the server made of the phrase just read: on to the next, or try it again. */
    fun after(u: SpeakerUi, r: EnrolReply): SpeakerUi {
        if (!r.ok) return u.copy(busy = false, msg = r.error.ifEmpty { "Could not check that phrase" }, bad = true)
        val res = EnrolResult(u.pos, r.accepted, r.seconds, r.consistency, r.problem, r.sayings, r.likeYou)
        return if (r.accepted) u.copy(busy = false, results = u.results + res, pos = u.pos + 1, msg = "", bad = false)
        else u.copy(busy = false, results = u.results + res, msg = r.problem.ifEmpty { "Try that one again." }, bad = true)
    }

    /** 0..1 of a full-scale level as the web's meter shows it. */
    fun meter(level: Float) = level.coerceIn(0f, 1f)
}

class SpeakerEvents(
    val onStart: () -> Unit = {},
    /** Record, or stop and send the phrase. */
    val onRecord: () -> Unit = {},
    val onFinish: () -> Unit = {},
    val onCancel: () -> Unit = {},
    val onForget: () -> Unit = {},
    /** Teach the short replies (capability "voice-short-words"). */
    val onWords: () -> Unit = {},
    val onSkip: () -> Unit = {},
    val onOwnerOnly: (Boolean) -> Unit = {},
)

/** Cru › Voice assistant, "Your voice" (the web's speaker()): whether Cru knows it, teaching it, and the training itself. */
@Composable
fun SpeakerPart(u: SpeakerUi, ev: SpeakerEvents, now: Long = System.currentTimeMillis(), onAsk: (SettingsQuestion) -> Unit = {}) = SettingsPart("Your voice") {
    val st = u.status
    if (st == null) { if (u.error.isEmpty()) DsLoading(fill = false) else SettingsWords(u.error); return@SettingsPart }
    if (u.active) { Training(u, st, ev); return@SettingsPart }
    if (!st.available) { SettingsWords("The voice check needs onnxruntime-node, which is not installed on this server."); return@SettingsPart }
    SettingsCard {
        val day = SettingsWhen.day(SettingsWhen.ms(st.enrolledAt), now)
        DsSettingRow(
            if (st.enrolled) "Enrolled" + (if (day.isEmpty()) "" else " $day") else "Not enrolled",
            desc = if (st.enrolled) "${st.phrases} phrases, ${fmtSec(st.seconds)} s of speech" else "Cru acts on any voice. Read a few short phrases so it knows yours: about a minute.",
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                DsButton(if (st.enrolled) "Enrol again" else "Enrol", ev.onStart, small = true, enabled = !u.busy)
                if (st.enrolled) DsIconButton("trash", "Forget my voice", {
                    onAsk(question("Forget your voice?", "Cru acts on any voice again, and admin mode no longer checks who is speaking.", "Forget it", danger = true, icon = "trash", onYes = ev.onForget))
                }, row = true, enabled = !u.busy)
            }
        }
        val sw = st.shortWords
        if (st.enrolled && u.wordsOk && sw != null) DsSettingRow("Short replies", desc = if (sw.trained) "${sw.words} of ${st.wordPrompts.size} taught" else "Not taught: a bare yes or no is too short to tell") {
            DsButton(if (sw.trained) "Teach again" else "Teach", ev.onWords, small = true, enabled = !u.busy)
        }
        DsSettingSwitch("Only act on my voice", st.ownerOnly, ev.onOwnerOnly, desc = "Anyone may ask Cru things. Only your voice, or typing, changes anything.", enabled = st.enrolled && !u.busy)
    }
    Said(u)
}

/** What the last step came to, or that it listens. */
@Composable
private fun Said(u: SpeakerUi) {
    if (u.recording) SettingsWords("Listening") else if (u.msg.isNotEmpty()) SettingsWords(u.msg, tone = if (u.bad) DsAlertTone.Bad else DsAlertTone.Info)
}

/** The phrases, or the short replies ([SpeakerUi.words]: each said a few times in one recording), one at a time. */
@Composable
private fun Training(u: SpeakerUi, st: SpeakerStatus, ev: SpeakerEvents) {
    val list = if (u.words) st.wordPrompts else st.prompts
    val min = if (u.words) st.minWords else st.minPhrases
    Column(
        Modifier.fillMaxWidth().background(DsColors.Bg1, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line, DsDimens.ShapeCard).padding(DsDimens.S4),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S3),
    ) {
        val asking = u.pos < list.size
        val enough = Enrolment.canFinish(u)
        Text(
            when {
                asking -> "${u.pos + 1} of ${list.size}" + (if (u.words) ", say it ${st.wordRepeats} times with a short pause between" else "")
                enough -> if (u.words) "All short replies said" else "All phrases read"
                else -> "At least $min are needed, ${Enrolment.kept(u)} so far"
            },
            style = DsType.Meta,
        )
        if (asking) Text(list[u.pos], style = DsType.Label.copy(fontSize = TrainText, lineHeight = TrainLine))
        if (asking) DsMeterLine(value = if (u.recording) Enrolment.meter(u.level) else 0f, label = "Loudness")
        SettingsButtons {
            when {
                asking -> {
                    DsButton(if (u.recording) "Stop" else "Record", ev.onRecord, variant = DsButtonVariant.Primary, icon = if (u.recording) "stop" else "mic", enabled = !u.busy)
                    if (u.words && !u.recording) DsButton("Skip", ev.onSkip, enabled = !u.busy)
                    if (enough && !u.recording) DsButton("Finish now", ev.onFinish, enabled = !u.busy)
                }
                enough -> DsButton("Finish", ev.onFinish, variant = DsButtonVariant.Primary, enabled = !u.busy)
                else -> DsButton("Start over", if (u.words) ev.onWords else ev.onStart, variant = DsButtonVariant.Primary)
            }
            DsButton(if (u.words && st.shortWords?.trained != true) "Not now" else "Cancel", ev.onCancel)
        }
        Said(u)
        for (r in u.results) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            DsIcon(if (r.accepted) "check" else "x", size = DsDimens.IconRow, tint = if (r.accepted) DsColors.Ok else DsColors.Bad)
            Text(
                (if (u.words) list.getOrElse(r.n) { "" } + (if (r.accepted) ", learnt from ${r.sayings} saying" + (if (r.sayings == 1) "" else "s") else "")
                else "Phrase ${r.n + 1}, ${fmtSec(r.seconds)} s" + (r.consistency?.let { ", ${Math.round(it * 100)}% like the others" } ?: "")) + (if (r.problem.isNotEmpty()) ": " + r.problem else ""),
                style = DsType.Desc,
            )
        }
    }
}

private val TrainText = 18.sp
private val TrainLine = 26.sp

private fun fmtSec(s: Double) = if (s == Math.floor(s)) s.toLong().toString() else "%.1f".format(java.util.Locale.US, s)
