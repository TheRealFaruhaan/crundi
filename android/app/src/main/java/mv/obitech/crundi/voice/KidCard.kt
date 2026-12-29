package mv.obitech.crundi.voice

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mv.obitech.crundi.api.KidApi
import mv.obitech.crundi.api.KidStatus
import mv.obitech.crundi.api.errorText
import mv.obitech.crundi.ui.ds.DsAlertLine
import mv.obitech.crundi.ui.ds.DsAlertTone
import mv.obitech.crundi.ui.ds.DsAsk
import mv.obitech.crundi.ui.ds.DsAskSpec
import mv.obitech.crundi.ui.ds.DsButton
import mv.obitech.crundi.ui.ds.DsButtonVariant
import mv.obitech.crundi.ui.ds.DsIconButton
import mv.obitech.crundi.ui.ds.DsNoticeBox
import mv.obitech.crundi.ui.ds.DsNoticePlace
import mv.obitech.crundi.ui.ds.dsPhone
import mv.obitech.crundi.ui.operations.SettingsButtons
import mv.obitech.crundi.ui.shell.LocalAppServices
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme
import mv.obitech.crundi.ui.theme.DsType

/**
 * The parent's "Kid mode" card in the app, as the web's #kid-card: while kid
 * mode is on (on the PC), what is playing and the time used, with Pause /
 * Resume, Add 15 min and End kid mode. Follows the server's 'voice-kid'
 * event; nothing at all on a server without kid mode. Its question opens
 * what waits for the owner ([onAsk]). [visible] false keeps
 * it listening without drawing it (Settings' own page of it is open).
 */
@Composable
fun KidCardRoute(visible: Boolean = true, onAsk: () -> Unit = {}) {
    if (LocalInspectionMode.current) return
    val app = LocalAppServices.current
    val shell by app.shell.state.collectAsStateWithLifecycle()
    val has = KidApi.KID in shell.capabilities
    var st by remember { mutableStateOf<KidStatus?>(null) }
    var error by remember { mutableStateOf("") }
    val scope = rememberCoroutineScope()
    LaunchedEffect(app, has) {
        if (!has) { st = null; return@LaunchedEffect }
        st = runCatching { app.api.kid.status() }.getOrNull()
        app.api.events.changes("voice-kid").collect { ev -> st = KidStatus.of(ev.data) ?: runCatching { app.api.kid.status() }.getOrNull() ?: st }
    }
    val k = st
    if (!visible || k == null || !k.on) return
    KidCard(k, error, onAsk = onAsk, onKid = { action ->
        error = ""
        scope.launch {
            try {
                app.api.kid.act(action)?.let { st = it }
            } catch (e: Exception) { error = errorText(e) }
        }
    })
}

/** One of the card's acts, and kid mode as it then is. */
internal suspend fun KidApi.act(action: String): KidStatus? = when (action) {
    "pause" -> pause(true)
    "resume" -> pause(false)
    "time" -> addTime(15)
    "end" -> { end(); KidStatus(on = false, pinSet = true) }
    else -> null
}

/**
 * The card itself (stateless, for screenshots), in the notices' place between the bars and the page (the web's
 * .shl-notices): never over a control. One line of at most 720 where there is room, else at most 460. Folds to a pill.
 */
@Composable
fun KidCard(k: KidStatus, error: String = "", now: Long = System.currentTimeMillis(), folded: Boolean = false, onAsk: (() -> Unit)? = null, onKid: (String) -> Unit = {}) = DsTheme {
    var shut by rememberSaveable { mutableStateOf(folded) }
    DsNoticePlace { line ->
        if (shut) {
            val src = remember { MutableInteractionSource() }
            val h = if (dsPhone()) DsDimens.IbPhone else DsDimens.HSm
            Row(
                Modifier.background(DsColors.Bg2, CircleShape).border(DsDimens.Hairline, DsColors.Line2, CircleShape)
                    .clip(CircleShape).clickable(src, indication = null, role = Role.Button, onClickLabel = "Show the kid mode card") { shut = false }
                    .heightIn(min = h).padding(horizontal = DsDimens.S3),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                KidDot(k)
                Text("Kid mode · ${k.minutes(kidNow(k, now))} min", style = DsType.Desc.copy(color = DsColors.T1))
            }
        } else KidFrame(k, error, now, onAsk, onKid, line = line, onFold = { shut = true })
    }
}

/** The same as a note in Cru's own screen, which covers the card. It does not fold. */
@Composable
fun KidOnNote(k: KidStatus, onKid: (String) -> Unit, onAsk: (() -> Unit)? = null, modifier: Modifier = Modifier, now: Long = System.currentTimeMillis()) = DsTheme {
    KidFrame(k, "", now, onAsk, onKid, modifier.padding(top = DsDimens.S2).widthIn(max = KidNoteMaxW))
}

/** The same in Settings' kid mode page, as wide as its column: the card is not over that page. */
@Composable
internal fun KidOnPage(k: KidStatus, now: Long, onAsk: (() -> Unit)?, onKid: (String) -> Unit) = KidFrame(k, "", now, onAsk, onKid)

private val KidNoteMaxW = 460.dp

/** What they are made of (build spec 7c, 2.4): its state, how long and what is playing, a question for the parent, the parent's buttons, and what failed. */
@Composable
private fun KidFrame(k: KidStatus, error: String, now: Long, onAsk: (() -> Unit)?, onKid: (String) -> Unit, modifier: Modifier = Modifier, line: Boolean = false, onFold: (() -> Unit)? = null) {
    var ending by remember { mutableStateOf(false) }
    val fold: @Composable () -> Unit = { if (onFold != null) DsIconButton("chevron-up", "Fold the kid mode card", onFold, row = true) }
    val acts: @Composable () -> Unit = {
        SettingsButtons {
            DsButton(if (k.paused) "Resume" else "Pause", { onKid(if (k.paused) "resume" else "pause") }, small = true)
            DsButton("Add 15 min", { onKid("time") }, small = true)
            DsButton("End kid mode", { ending = true }, small = true, variant = DsButtonVariant.Danger)
        }
    }
    DsNoticeBox(line, modifier) {
        if (line) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2)) {
            KidDot(k)
            Text("Kid mode is on", style = DsType.Label, maxLines = 1)
            Text(kidLine(k, kidNow(k, now)), style = DsType.Desc, modifier = Modifier.weight(1f))
            acts()
            fold()
        } else {
            Row(verticalAlignment = Alignment.CenterVertically) {
                KidDot(k)
                Text("Kid mode is on", style = DsType.Label, modifier = Modifier.weight(1f).padding(start = DsDimens.S2))
                fold()
            }
            Text(kidLine(k, kidNow(k, now)), style = DsType.Desc)
        }
        k.asks.firstOrNull()?.let { DsAlertLine(DsAlertTone.Info, "Asking you: " + it.title, icon = "message-square", actionLabel = if (onAsk != null) "Open" else null, onAction = onAsk) }
        if (!line) acts()
        if (error.isNotEmpty()) Text(error, style = DsType.Desc.copy(color = DsColors.Bad), modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
    }
    if (ending) DsAsk(DsAskSpec("End kid mode on the kid screen now?", "", confirm = "End kid mode", danger = true), { ending = false; onKid("end") }, { ending = false })
}

@Composable
private fun KidDot(k: KidStatus) = Box(Modifier.size(DsDimens.Dot).background(if (k.paused) DsColors.T3 else DsColors.Warn, CircleShape))

/** [start], then the clock again each time the minutes shown change: one wait to the next minute, nothing between. */
@Composable
private fun kidNow(k: KidStatus, start: Long): Long {
    if (LocalInspectionMode.current) return start
    val now by produceState(System.currentTimeMillis(), k.since) {
        while (k.since > 0) { delay(60_000 - (System.currentTimeMillis() - k.since).coerceAtLeast(0) % 60_000 + 50); value = System.currentTimeMillis() }
    }
    return now
}

/** "12 min, +15 added · Letters · paused". */
fun kidLine(kid: KidStatus, now: Long): String =
    listOfNotNull(
        kid.screen.where().takeIf { it.isNotEmpty() },
        "${kid.minutes(now)} min" + (if (kid.extraMinutes > 0) ", +${kid.extraMinutes} added" else ""),
        kid.playing.takeIf { it.isNotBlank() },
        if (kid.paused) "paused" else null,
    ).joinToString(" · ")
