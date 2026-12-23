package mv.obitech.crundi.voice

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import mv.obitech.crundi.ui.ds.dsFloatShadow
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
 * it listening without drawing it (a screen it would cover).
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
                when (action) {
                    "pause" -> app.api.kid.pause(true)
                    "resume" -> app.api.kid.pause(false)
                    "time" -> app.api.kid.addTime(15)
                    "end" -> { app.api.kid.end(); KidStatus(on = false, pinSet = true) }
                    else -> null
                }?.let { st = it }
            } catch (e: Exception) { error = errorText(e) }
        }
    })
}

/** The card itself (stateless, for screenshots), over every page: 12 under the top bar, centred. Folds to a small pill. */
@Composable
fun KidCard(k: KidStatus, error: String = "", now: Long = System.currentTimeMillis(), folded: Boolean = false, onAsk: (() -> Unit)? = null, onKid: (String) -> Unit = {}) = DsTheme {
    var shut by rememberSaveable { mutableStateOf(folded) }
    Box(Modifier.fillMaxWidth().padding(top = DsDimens.S3, start = DsDimens.S3, end = DsDimens.S3), contentAlignment = Alignment.TopCenter) {
        if (shut) {
            val src = remember { MutableInteractionSource() }
            val h = if (dsPhone()) DsDimens.IbPhone else DsDimens.HSm
            Row(
                Modifier.dsFloatShadow(h / 2).background(DsColors.Bg2, CircleShape).border(DsDimens.Hairline, DsColors.Line2, CircleShape)
                    .clip(CircleShape).clickable(src, indication = null, role = Role.Button, onClickLabel = "Show the kid mode card") { shut = false }
                    .heightIn(min = h).padding(horizontal = DsDimens.S3),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.S2),
            ) {
                KidDot(k)
                Text("Kid mode · ${k.minutes(kidNow(k, now))} min", style = DsType.Desc.copy(color = DsColors.T1))
            }
        } else KidFrame(k, error, now, onAsk, onKid, Modifier.widthIn(max = KidCardMaxW).dsFloatShadow(DsDimens.RCard), onFold = { shut = true })
    }
}

/** The same as a note in Cru's own screen, which covers the card. It does not fold. */
@Composable
fun KidOnNote(k: KidStatus, onKid: (String) -> Unit, onAsk: (() -> Unit)? = null, modifier: Modifier = Modifier, now: Long = System.currentTimeMillis()) = DsTheme {
    KidFrame(k, "", now, onAsk, onKid, modifier.padding(top = DsDimens.S2).widthIn(max = KidCardMaxW))
}

private val KidCardMaxW = 460.dp

/** What both are made of (build spec 7c, 2.4): its state, how long and what is playing, a question for the parent, the parent's buttons, and what failed. */
@Composable
private fun KidFrame(k: KidStatus, error: String, now: Long, onAsk: (() -> Unit)?, onKid: (String) -> Unit, modifier: Modifier, onFold: (() -> Unit)? = null) {
    var ending by remember { mutableStateOf(false) }
    Column(
        modifier.fillMaxWidth().background(DsColors.Bg2, DsDimens.ShapeCard).border(DsDimens.Hairline, DsColors.Line2, DsDimens.ShapeCard).padding(DsDimens.S3),
        verticalArrangement = Arrangement.spacedBy(DsDimens.S2),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            KidDot(k)
            Text("Kid mode is on", style = DsType.Label, modifier = Modifier.weight(1f).padding(start = DsDimens.S2))
            if (onFold != null) DsIconButton("chevron-up", "Fold the kid mode card", onFold, row = true)
        }
        Text(kidLine(k, kidNow(k, now)), style = DsType.Desc)
        k.asks.firstOrNull()?.let { DsAlertLine(DsAlertTone.Info, "Asking you: " + it.title, icon = "message-square", actionLabel = if (onAsk != null) "Open" else null, onAction = onAsk) }
        SettingsButtons {
            DsButton(if (k.paused) "Resume" else "Pause", { onKid(if (k.paused) "resume" else "pause") }, small = true)
            DsButton("Add 15 min", { onKid("time") }, small = true)
            DsButton("End kid mode", { ending = true }, small = true, variant = DsButtonVariant.Danger)
        }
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
        "${kid.minutes(now)} min" + (if (kid.extraMinutes > 0) ", +${kid.extraMinutes} added" else ""),
        kid.playing.takeIf { it.isNotBlank() },
        if (kid.paused) "paused" else null,
    ).joinToString(" · ")
