package mv.obitech.crundi.voice

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import mv.obitech.crundi.api.KidApi
import mv.obitech.crundi.api.KidArea
import mv.obitech.crundi.api.KidGame
import mv.obitech.crundi.api.KidGames
import mv.obitech.crundi.api.KidGamesSettings
import mv.obitech.crundi.api.KidPoint
import mv.obitech.crundi.api.KidProgress
import mv.obitech.crundi.api.KidStatus
import mv.obitech.crundi.api.PlayDay
import mv.obitech.crundi.api.VoiceSettings
import mv.obitech.crundi.api.ErrorWords
import mv.obitech.crundi.api.errorOrUnsupported
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsEmpty
import mv.obitech.crundi.ui.ds.DsLoading
import mv.obitech.crundi.ui.ds.DsOutputBox
import mv.obitech.crundi.ui.ds.DsPageDimens
import mv.obitech.crundi.ui.ds.DsSegmented
import mv.obitech.crundi.ui.ds.DsSettingRow
import mv.obitech.crundi.ui.ds.DsSettingSwitch
import mv.obitech.crundi.ui.ds.DsSmallField
import mv.obitech.crundi.ui.ds.DsSwitch
import mv.obitech.crundi.ui.ds.DsWhenField
import mv.obitech.crundi.ui.ds.DsWhenKind
import mv.obitech.crundi.ui.ds.dsFieldHeight
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.ds.dsWhenWidth
import mv.obitech.crundi.ui.nav.LocalNavigator
import mv.obitech.crundi.ui.operations.Actions
import mv.obitech.crundi.ui.operations.LocalSettingsPane
import mv.obitech.crundi.ui.operations.Load
import mv.obitech.crundi.ui.operations.SettingsAsk
import mv.obitech.crundi.ui.operations.SettingsButtons
import mv.obitech.crundi.ui.operations.SettingsCard
import mv.obitech.crundi.ui.operations.SettingsColumn
import mv.obitech.crundi.ui.operations.SettingsForm
import mv.obitech.crundi.ui.operations.SettingsLoaded
import mv.obitech.crundi.ui.operations.SettingsPage
import mv.obitech.crundi.ui.operations.SettingsPageFrame
import mv.obitech.crundi.ui.operations.SettingsPart
import mv.obitech.crundi.ui.operations.SettingsPickRow
import mv.obitech.crundi.ui.operations.SettingsQuestion
import mv.obitech.crundi.ui.operations.SettingsWhen
import mv.obitech.crundi.ui.operations.SettingsWords
import mv.obitech.crundi.ui.operations.question
import mv.obitech.crundi.ui.operations.rememberActions
import mv.obitech.crundi.ui.operations.withNow
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.shell.LocalOpenApprovals
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/*
 * Cru › Kid mode (capability "voice-kid"; the web's crundi-settings-cru.js): starting it, how kid Cru talks, the
 * overnight games, what the child is learning, the games, and kid Cru's notes about the child. Nothing here is ever
 * shown on the kid screen. While kid mode is on the server refuses most of it, so that part is off. The PIN, and the
 * PC lock it also opens, are a page of their own (PinPageRoute).
 */

data class KidPageState(
    val status: Load<KidStatus> = Load.Loading,
    /** Cru's settings on the server, kid Cru's part of them; null when they could not be read. */
    val settings: VoiceSettings? = null,
    val range: String = "month",
    val progress: Load<KidProgress> = Load.Loading,
    val games: KidGames? = null,
    /** What kid Cru remembers (friend.md). */
    val friend: String = "",
    /** What is being changed now: "start", "name", a game's id. */
    val busy: String? = null,
    val note: Actions.Note? = null,
    val now: Long = System.currentTimeMillis(),
)

@Immutable
class KidEvents(
    val onStart: () -> Unit = {},
    /** Kid mode is on: "pause", "resume", "time" (15 minutes more) or "end". */
    val onKid: (String) -> Unit = {},
    val onPin: () -> Unit = {},
    val onChattiness: (String) -> Unit = {},
    val onVoice: (String) -> Unit = {},
    val onWait: (Int) -> Unit = {},
    val onReflex: (Boolean) -> Unit = {},
    val onGamesNight: (KidGamesSettings) -> Unit = {},
    val onRange: (String) -> Unit = {},
    val onReset: () -> Unit = {},
    /** A game: enable, disable or rollback. */
    val onGame: (KidGame, String) -> Unit = { _, _ -> },
    val onParentName: (String, () -> Unit) -> Unit = { _, _ -> },
    val onForget: () -> Unit = {},
    val onRetry: () -> Unit = {},
    val onCloseNote: () -> Unit = {},
    val onBack: () -> Unit = {},
)

@Composable
fun KidPageRoute() {
    val app = LocalAppServices.current
    val nav = LocalNavigator.current
    val kid = app.api.kid
    val voice = app.api.voice
    val pane = LocalSettingsPane.current
    val actions = rememberActions()
    var s by remember { mutableStateOf(KidPageState()) }
    var seq by remember { mutableIntStateOf(0) }
    LaunchedEffect(seq) {
        val st = try { kid.status() } catch (e: CancellationException) { throw e } catch (e: Exception) { s = s.copy(status = Load.Failed(errorOrUnsupported(e))); return@LaunchedEffect }
        if (st == null) { s = s.copy(status = Load.Failed(ErrorWords.NOT_SUPPORTED)); return@LaunchedEffect }
        coroutineScope {
            val set = async { runCatching { voice.settings() }.getOrNull() }
            val games = async { runCatching { kid.games() }.getOrNull() }
            val friend = async { runCatching { kid.friend() }.getOrDefault("") }
            // Waited for first, then put in: what arrived meanwhile (progress, a range picked) stays.
            val gotSet = set.await(); val gotGames = games.await(); val gotFriend = friend.await()
            s = s.copy(status = Load.Ready(st), settings = gotSet, games = gotGames, friend = gotFriend)
        }
        // Seen: a new game is no longer marked new the next time.
        if (!st.on && s.games?.games?.any { it.isNew } == true) runCatching { kid.game("", "seen") }
    }
    LaunchedEffect(seq, s.range) {
        val r = s.range
        val got = try { Load.Ready(kid.progress(r)) } catch (e: CancellationException) { throw e } catch (e: Exception) { Load.Failed(errorOrUnsupported(e)) }
        if (s.range == r) s = s.copy(progress = got)
    }
    // Switched, paused or given time anywhere; the overnight work changed a game.
    LaunchedEffect(kid) {
        app.api.events.changes("voice-kid", "voice-kid-games").collect { ev ->
            if (ev.name == "voice-kid-games") runCatching { kid.games() }.getOrNull()?.let { s = s.copy(games = it) }
            else {
                val next = KidStatus.of(ev.data)
                val was = s.status.valueOrNull
                if (next == null || was == null || next.on != was.on) seq++
                else s = s.copy(status = Load.Ready(next.copy(instructions = next.instructions.ifEmpty { was.instructions }, parentName = next.parentName.ifEmpty { was.parentName })))
            }
        }
    }
    fun save(call: suspend () -> VoiceSettings) = actions.run("save") { val got = call(); s = s.copy(settings = got) }
    KidPageScreen(
        s.copy(busy = actions.busy, note = actions.note),
        KidEvents(
            onStart = { actions.run("start", "Kid mode is on") { val got = kid.start(); s = s.copy(status = Load.Ready(got)); seq++ } },
            onKid = { action -> actions.run("kid") { kid.act(action)?.let { got -> s = s.copy(status = Load.Ready(s.status.valueOrNull?.let { was -> got.copy(instructions = got.instructions.ifEmpty { was.instructions }, parentName = got.parentName.ifEmpty { was.parentName }) } ?: got)) } } },
            onPin = { if (pane != null) pane.open(SettingsPage.Pin) else nav.to(SettingsPage.Pin.route) },
            onChattiness = { v -> save { voice.saveKid(kidChattiness = v) } },
            onVoice = { v -> save { voice.saveKid(kidVoice = v) } },
            onWait = { v -> save { voice.saveKid(kidPauseMs = v) } },
            onReflex = { v -> save { voice.saveKid(kidReflex = v) } },
            onGamesNight = { v -> save { voice.saveKid(kidGames = v) } },
            onRange = { r -> s = s.copy(range = r) },
            onReset = { actions.run("reset", after = { seq++ }) { kid.resetProgress() } },
            onGame = { g, action -> actions.run(g.id) { val got = kid.game(g.id, action); s = s.copy(games = got) } },
            onParentName = { name, done ->
                actions.run("name", after = done) {
                    kid.parentName(name)
                    s.status.valueOrNull?.let { s = s.copy(status = Load.Ready(it.copy(parentName = name))) }
                }
            },
            onForget = { actions.run("forget") { kid.forgetFriend(); s = s.copy(friend = "") } },
            onRetry = { s = s.copy(status = Load.Loading); seq++ },
            onCloseNote = actions::clear,
            onBack = { nav.back() },
        ),
    )
}

private val RANGES = listOf("week" to "Week", "month" to "Month", "all" to "All")


@Composable
fun KidPageScreen(s: KidPageState, ev: KidEvents = KidEvents()) {
    var q by remember { mutableStateOf<SettingsQuestion?>(null) }
    var naming by remember { mutableStateOf(false) }
    SettingsPageFrame(SettingsPage.Kid, s.note.takeIf { !naming }, ev.onCloseNote, ev.onBack) {
        SettingsLoaded(s.status, "kid mode", ev.onRetry, SettingsPage.Kid.icon) { k ->
            val on = k.on
            SettingsColumn {
                // The card over the tabs stands here instead while this page is open: said once, with its buttons.
            if (on) Column(verticalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                KidOnPage(k, s.now, LocalOpenApprovals.current, ev.onKid)
                Text((if (k.since > 0) "Since ${SettingsWhen.at(k.since, s.now)}. " else "") + "On its own screen only the PIN ends it.", style = DsType.Desc)
            }
                SettingsPart(note = "A locked full screen where Cru is your child’s friend: learning games, chats and stories, and only the YouTube channels you approve. It has its own conversation and never sees your work. If your child says something worrying, Cru answers kindly, sends them to a grown-up they trust, and sends you a short note. Nothing is recorded. Cru can also start it when you ask.") {
                    SettingsCard {
                        DsSettingRow("Start kid mode on the PC", desc = if (k.pinSet) null else "Set a PIN first: it is the only way out.", enabled = !on && k.pinSet) {
                            DsButton("Start", ev.onStart, variant = DsButtonVariant.Primary, busy = s.busy == "start")
                        }
                        DsSettingRow("Uses your PIN", value = if (k.pinSet) "Set" else "Not set", onClick = ev.onPin)
                    }
                }
                s.settings?.let { TalksPart(it, on, ev) }
                ProgressPart(s, on, ev) { q = it }
                s.games?.let { GamesPart(it, on, s, ev) { x -> q = x } }
                SettingsCard {
                    DsSettingRow("What your child calls you", desc = "“Let me ask Daddy!” Empty: your grown-up.", value = k.parentName.ifEmpty { "Not set" }, enabled = !on, onClick = { ev.onCloseNote(); naming = true })
                }
                SettingsPart("What kid Cru remembers", note = "A first name and likes only, never an address, a school or anything private.", end = {
                    DsButton("Clear", {
                        q = question("Clear what kid Cru remembers?", "It starts again with your child, as if they had just met.", "Clear", danger = true, icon = "trash", onYes = ev.onForget)
                    }, small = true, enabled = !on, busy = s.busy == "forget")
                }) { DsOutputBox(s.friend.trim(), empty = "Nothing yet", follow = false) }
                SettingsPart("Your instructions for kid Cru", note = "Tell Cru outside kid mode (“the kid’s name is Sara”, “no videos after 7 pm”), or edit kid-mode.md in its notebook. Kid mode can only read it.") {
                    DsOutputBox(k.instructions.trim(), empty = "None yet", follow = false)
                }
            }
            if (naming) ParentNameForm(k.parentName, s.busy == "name", s.note?.takeIf { it.error }?.text, { ev.onParentName(it) { naming = false } }, { naming = false; ev.onCloseNote() })
        }
    }
    SettingsAsk(q) { q = null }
}

@Composable
private fun ParentNameForm(now: String, busy: Boolean, error: String?, onSave: (String) -> Unit, onCancel: () -> Unit) {
    var name by remember { mutableStateOf(now) }
    val long = name.trim().length > 60
    val save = { if (!long) onSave(name.trim()) }
    SettingsForm("What your child calls you", "Save", save, onCancel, busy, error, enabled = !long) {
        DsSmallField(name, { name = it }, Modifier.fillMaxWidth(), placeholder = "Daddy, Mummy, Baba", error = if (long) "At most 60 letters" else null, height = dsFieldHeight(), actions = KeyboardActions(onDone = { save() }))
    }
}

/** How kid Cru talks, and when its games are improved; while kid mode runs neither can be changed ([on]; ruling 1). */
@Composable
private fun TalksPart(v: VoiceSettings, on: Boolean, ev: KidEvents) {
    SettingsPart("How kid Cru talks", note = if (on) "Kid mode is on: end it to change these" else null) {
        SettingsCard {
            SettingsPickRow("Chattiness", v.kidChattiness, KidApi.CHATTINESS, ev.onChattiness, enabled = !on)
            SettingsPickRow("Voice", v.kidVoice.orEmpty(), KidApi.VOICES, ev.onVoice, enabled = !on)
            SettingsPickRow("Wait before answering", v.kidPauseMs.toString(), withNow(KidApi.WAITS, v.kidPauseMs).map { it.toString() to CruWords.seconds(it) }, { ev.onWait(it.toInt()) }, desc = "Small children pause longer.", enabled = !on)
            DsSettingSwitch("Instant cheers in games", v.kidReflex, ev.onReflex, desc = "A quick line the moment something goes right, or is tried again.", enabled = !on)
        }
    }
    v.kidGames?.let { g ->
        SettingsPart("Improve games overnight", note = "Your own Claude Code improves a game or two and makes a new one, from what your child played. Each change is checked for safety before it is used; one that fails stays off.") {
            SettingsCard {
                DsSettingSwitch("On a night after it was used", g.improve, { ev.onGamesNight(g.copy(improve = it)) }, enabled = !on)
                DsSettingRow("From", controlW = dsWhenWidth(DsWhenKind.Time), enabled = !on) { DsWhenField(g.from, { ev.onGamesNight(g.copy(from = it)) }, DsWhenKind.Time, "From", enabled = !on) }
                DsSettingRow("To", controlW = dsWhenWidth(DsWhenKind.Time), enabled = !on) { DsWhenField(g.to, { ev.onGamesNight(g.copy(to = it)) }, DsWhenKind.Time, "To", enabled = !on) }
            }
        }
    }
}

@Composable
private fun ProgressPart(s: KidPageState, on: Boolean, ev: KidEvents, onAsk: (SettingsQuestion) -> Unit) = SettingsPart(
    "Progress", end = { DsSegmented(RANGES.map { it.second }, RANGES.indexOfFirst { it.first == s.range }.coerceAtLeast(0), { ev.onRange(RANGES[it].first) }) },
) {
    when (val l = s.progress) {
        Load.Loading -> DsLoading(fill = false)
        is Load.Failed -> SettingsWords("Progress could not be read")
        is Load.Ready -> {
            val p = l.value
            for (n in p.notes) SettingsWords(n)
            val played = p.areas.filter { it.played }
            if (played.isEmpty()) DsEmpty("Nothing measured yet", icon = "smile", body = "Levels come from the games your child plays.", fill = false)
            else {
                SettingsCard { for (a in played) AreaRow(a) }
                if (p.playTime.isNotEmpty()) PlayTime(p.playTime, p.totalMinutes)
                SettingsButtons {
                    DsButton("Reset progress", { onAsk(question("Reset the progress?", "Every level and the whole history are forgotten.", "Reset", danger = true, icon = "trash", onYes = ev.onReset)) }, small = true, variant = DsButtonVariant.Danger, enabled = !on, busy = s.busy == "reset")
                }
            }
        }
    }
}

/** One area: what is mastered and being learnt, its line over time, its level and which way it goes. */
@Composable
private fun AreaRow(a: KidArea) {
    val words = listOfNotNull(
        a.about.ifEmpty { null },
        a.mastered.takeIf { it.isNotEmpty() }?.let { "Mastered: " + it.joinToString("; ") },
        a.learning.takeIf { it.isNotEmpty() }?.let { "Learning now: " + it.joinToString("; ") },
    ).joinToString(" · ")
    DsSettingRow(a.label, desc = words.ifEmpty { null }, controlW = if (dsPhone()) DsPageDimens.SetControlWPhone else DsPageDimens.SetValueMax) {
        val level = "Level " + (if (a.level > 0) fmtLevel(a.level) else "-") + " of 5" + (trendWord(a.trend).let { if (it.isEmpty()) "" else ", $it" })
        if (dsPhone()) Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(DsDimens.S1)) { Spark(a.series); Text(level, style = DsType.Meta) }
        else Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) { Spark(a.series); Text(level, style = DsType.Meta, maxLines = 1) }
    }
}

/** Which way it goes: "rising", "dipping", "steady", or "". */
fun trendWord(t: String): String = when (t) { "up" -> "rising"; "down" -> "dipping"; "steady" -> "steady"; else -> "" }

private fun fmtLevel(v: Double) = if (v == Math.floor(v)) v.toLong().toString() else "%.1f".format(Locale.US, v)

/** Where each point of a sparkline goes in a [w] by [h] box (2 px in from each edge), mastery 0..1 bottom to top. Tested. */
fun sparkPoints(series: List<KidPoint>, w: Float, h: Float): List<Offset> {
    if (series.size < 2) return emptyList()
    val pad = 2f
    return series.mapIndexed { i, pt ->
        Offset(pad + i / (series.size - 1f) * (w - 2 * pad), pad + (1f - pt.mastery.toFloat().coerceIn(0f, 1f)) * (h - 2 * pad))
    }
}

/** Mastery over time: a line, nothing else. */
@Composable
private fun Spark(series: List<KidPoint>) {
    if (series.size < 2) { if (series.isNotEmpty()) Text("One day so far", style = DsType.Meta); return }
    Canvas(Modifier.size(SparkW, SparkH).semantics { contentDescription = "Mastery over time" }) {
        val pts = sparkPoints(series, size.width, size.height)
        val path = Path().apply { pts.forEachIndexed { i, o -> if (i == 0) moveTo(o.x, o.y) else lineTo(o.x, o.y) } }
        drawPath(path, DsColors.T2, style = Stroke(width = DsDimens.Drawn.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}

/** Play time a day: the last 31 days of the range as bars, and the total. */
@Composable
private fun PlayTime(days: List<PlayDay>, total: Long) {
    SettingsWords("Played $total minutes")
    val shown = days.takeLast(31)
    val max = (shown.maxOfOrNull { it.minutes } ?: 1.0).coerceAtLeast(1.0)
    Row(Modifier.fillMaxWidth().height(BarsH), horizontalArrangement = Arrangement.spacedBy(DsDimens.S05), verticalAlignment = Alignment.Bottom) {
        for (d in shown) Box(
            Modifier.weight(1f, fill = false).widthIn(max = BarMaxW).fillMaxWidth().height(((d.minutes / max) * (BarsH.value - 2)).coerceAtLeast(2.0).dp)
                .background(DsColors.T2, RoundedCornerShape(topStart = DsDimens.S05, topEnd = DsDimens.S05)).semantics { contentDescription = "${d.date}: ${CruWords.number(d.minutes)} min" },
        )
    }
}

private val SparkW = 96.dp
private val SparkH = 24.dp
private val BarsH = 48.dp
private val BarMaxW = 14.dp

@Composable
private fun GamesPart(gs: KidGames, on: Boolean, s: KidPageState, ev: KidEvents, onAsk: (SettingsQuestion) -> Unit) {
    val run = gs.workshop?.runs?.firstOrNull()
    val last = run?.let {
        "Last night’s work, ${SettingsWhen.at(it.atMs, s.now)}: ${it.created.size} new, ${it.updated.size} improved, ${it.failed.size} refused by the checks." + (if (it.summary.isNotEmpty()) " " + it.summary.take(300) else "")
    }
    SettingsPart("Games", note = last) {
        if (gs.games.isEmpty()) DsEmpty("No games yet", icon = "gamepad", fill = false)
        else SettingsCard {
            for (g in gs.games) {
                val name = g.title.ifEmpty { g.id }
                val label = name + (if (g.isNew) ", new" else "") + (if (g.changedByWorkshop) ", version ${g.version}" else "")
                val desc = listOfNotNull(
                    g.skills.joinToString(", ").ifEmpty { null },
                    g.ageRange.ifEmpty { null }?.let { "ages $it" },
                    if (g.createdBy == "workshop") "made overnight" else null,
                ).joinToString(" · ").ifEmpty { null }
                val flip = { v: Boolean -> ev.onGame(g, if (v) "enable" else "disable") }
                val able = !on && s.busy != g.id
                if (!g.hasPrev) DsSettingSwitch(label, g.enabled, flip, desc = desc, enabled = able)
                else DsSettingRow(label, desc = desc, enabled = able) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
                        DsButton("Roll back", { onAsk(question("Roll back $name?", "The version before the last overnight change comes back.", "Roll back", icon = "undo") { ev.onGame(g, "rollback") }) }, small = true)
                        DsSwitch(g.enabled, flip, label)
                    }
                }
            }
        }
    }
}
