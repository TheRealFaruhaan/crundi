package mv.obitech.crundi.ui.ds

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalInspectionMode
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import mv.obitech.crundi.ui.components.motionStill
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsMotion
import mv.obitech.crundi.ui.theme.DsType

/** The connection as the top bar says it: connected, reconnecting, or offline (offline and disconnected alike). */
enum class DsConnState(val word: String, val dot: DsDotKind) {
    Connected("Connected", DsDotKind.Ok),
    Reconnecting("Reconnecting", DsDotKind.Warn),
    Offline("Offline", DsDotKind.Bad),
}

/**
 * The connection dot (the web's ds-conn): a still status dot (--ok
 * connected, --warn reconnecting, --bad offline; it never pulses) and the word
 * in 12 --t2, 8 apart. `word = false` drops the word (under 740 and on the
 * phone). It is a button: it opens the connection popover or sheet ("Connected
 * to dev.faruhaan.com", Telegram's state; Q8). Pressed, and while that is open
 * (`open`), --bg3.
 */
@Composable
fun DsConnection(
    state: DsConnState,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    word: Boolean = true,
    open: Boolean = false,
    interactionSource: MutableInteractionSource? = null,
) {
    val src = dsSource(interactionSource)
    val pressed by src.collectIsPressedAsState()
    val focused by src.collectIsFocusedAsState()
    Row(
        modifier
            .dsFocusRing(focused, DsDimens.ShapeCtl)
            .heightIn(min = DsDimens.HSm)
            .widthIn(min = DsDimens.HSm)
            .background(dsColor(if (pressed || open) DsColors.Pressed else Color.Transparent), DsDimens.ShapeCtl)
            .clickable(interactionSource = src, indication = null, role = Role.Button, onClickLabel = "Connection", onClick = onClick)
            .semantics { contentDescription = state.word }
            .padding(horizontal = DsDimens.S2),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(DsDimens.ConnDotGap, Alignment.CenterHorizontally),
    ) {
        DsStatusDot(state.dot)
        if (word) Text(state.word, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, softWrap = false)
    }
}

/** What the reconnect line shows. */
enum class DsReconnect {
    /** Nothing: connected and settled. */
    Hidden,
    /** Reconnecting: a 30% --warn segment sweeping (a live state, so it may move while it lasts). */
    Busy,
    /** Offline: a still --bad line. */
    Off,
    /** Connected again: --ok, fading out once in 1.6 s, then nothing is drawn. */
    Back,
}

/**
 * The reconnect line (the web's ds-reconn) at the foot of the top bar: 2
 * high. Its words ("Reconnecting", "Still trying. Crundi may be restarting",
 * "This device is offline", "Connected again") are told to a screen reader
 * politely as they change (`words`).
 *
 * Only Busy moves for as long as it lasts, eased as the web's sweep is; under
 * reduced motion and in screenshots it is a still full --warn line. Back fades
 * out once in 1.6 s and stops; a fade stays under reduced motion, as on the web
 * (only a picture shows it whole). Hidden draws nothing, and composes nothing that
 * moves.
 */
@Composable
fun DsReconnectLine(state: DsReconnect, modifier: Modifier = Modifier, words: String? = null) {
    if (state == DsReconnect.Hidden) return
    val still = motionStill()
    val inspect = LocalInspectionMode.current
    val said = if (words != null) Modifier.semantics { contentDescription = words; liveRegion = LiveRegionMode.Polite } else Modifier
    Box(modifier.fillMaxWidth().height(DsDimens.ReconnH).then(said)) {
        when (state) {
            DsReconnect.Busy -> if (still) Box(Modifier.fillMaxWidth().height(DsDimens.ReconnH).background(DsColors.Warn)) else Sweep()
            DsReconnect.Off -> Box(Modifier.fillMaxWidth().height(DsDimens.ReconnH).background(DsColors.Bad))
            DsReconnect.Back -> {
                val alpha = remember { Animatable(1f) }
                LaunchedEffect(inspect) { if (!inspect) alpha.animateTo(0f, tween(DsDimens.ReconnBackFadeMs, easing = DsMotion.Ease)) }
                Box(Modifier.fillMaxWidth().height(DsDimens.ReconnH).graphicsLayer { this.alpha = alpha.value }.background(DsColors.Ok))
            }
            DsReconnect.Hidden -> Unit
        }
    }
}

/** The sweep: a segment 30% of the width crossing the line again and again. A frame is a draw, never a recomposition. */
@Composable
private fun Sweep() {
    val at: State<Float> = rememberInfiniteTransition(label = "ds-reconn").animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(DsDimens.ReconnSweepMs, easing = DsMotion.Ease), RepeatMode.Restart),
        label = "ds-reconn-at",
    )
    Box(
        Modifier.fillMaxWidth().height(DsDimens.ReconnH).drawBehind {
            // The web's translateX(-100%) to translateX(334%) of a segment 30% wide.
            val w = size.width * DsDimens.ReconnSweepShare
            val x = -w + (DsDimens.ReconnSweepTo + 1f) * w * at.value
            drawRect(DsColors.Warn, Offset(x, 0f), Size(w, size.height))
        },
    )
}
