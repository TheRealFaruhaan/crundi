package mv.obitech.crundi.ui.workbench

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.api.model.Pane
import mv.obitech.crundi.ui.ds.DsParkedCard
import mv.obitech.crundi.ui.ds.DsParkedFold
import mv.obitech.crundi.ui.ds.ParkedCardModel
import mv.obitech.crundi.ui.mini.MiniParked
import mv.obitech.crundi.ui.mini.miniActivity
import mv.obitech.crundi.ui.mini.miniTarget
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsChatLog
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsTheme

/*
 * A parked pane (build spec 4, 3.1; the web's .parked-cell): what it last
 * showed, still and at 45% with a fade into the ground, and the parked card
 * at its foot in the composer's place. The workbench's parked terminal,
 * shell and chat without a conversation draw it here; a parked chat with a
 * conversation draws it through its chat screen (Chat.kt's SleepingChat),
 * which adds Peek and the composer.
 */

/** How strong the transcript behind the card is (ds-pk: opacity .45, no blur, no filter). */
const val PARKED_TRANSCRIPT_ALPHA = 0.45f
/** The fade over the transcript's last 48 above the card. */
private val ParkedFade = 48.dp

/**
 * What a chat waking in a pane still owes the id it comes back under (known f): the box's [draft], and [send],
 * the Peek message to send there once it is up (null: only wake it), resumed by [mode] from the id [from]. The pane's chat screen
 * under the new id takes it and finishes the job, so a send is never lost to the move.
 */
data class PaneCarry(val draft: String, val send: String?, val mode: String, val from: String)

/**
 * How a chat in a workbench pane comes back: [resume] is the workbench's resume, which keeps its slot when it
 * comes back under another id (WorkbenchController.resumeNow) and keeps the [PaneCarry] for that id; [take]
 * hands it over to the screen of the new id, once. Null outside the workbench (the chat screen, the bubble).
 */
class PaneResume(
    val resume: suspend (id: String, mode: String, carry: PaneCarry?) -> String,
    val take: (id: String) -> PaneCarry?,
)

val LocalPaneResume = staticCompositionLocalOf<PaneResume?> { null }

/**
 * The transcript behind the card: at 45%, the last 48 fading to the ground (a mask on it, not a layer over it),
 * not to be read by a screen reader nor touched.
 */
fun Modifier.parkedTranscript(): Modifier = this
    .graphicsLayer { alpha = PARKED_TRANSCRIPT_ALPHA; compositingStrategy = CompositingStrategy.Offscreen }
    .drawWithContent {
        drawContent()
        val fade = ParkedFade.toPx().coerceAtMost(size.height)
        drawRect(
            Brush.verticalGradient(0f to Color.Black, 1f to Color.Transparent, startY = size.height - fade, endY = size.height),
            blendMode = BlendMode.DstIn,
        )
    }
    .clearAndSetSemantics { }

/**
 * A parked pane: [preview] (the conversation or the terminal's last screen; the still GhostLines until it
 * comes) at 45% with the fade, and the parked card of [pane] at the foot. [busy] is the mode whose answer is
 * awaited, [error] why it failed. [onPeek] is the card's Peek (offered for a chat with a conversation).
 * [now] is when the card is drawn (its "3 hours ago"); worked out once per row, never ticking.
 */
@Composable
fun ParkedBody(
    pane: Pane?,
    onResume: (mode: String) -> Unit,
    busy: String? = null,
    error: String? = null,
    onDismissError: () -> Unit = {},
    onPeek: () -> Unit = {},
    now: Long? = null,
    preview: @Composable () -> Unit = { GhostLines() },
) {
    val at = now ?: remember(pane?.id, pane?.parkedAt) { System.currentTimeMillis() }
    val m = remember(pane, at) { pane?.let { ParkedCardModel.of(it, at) } }
    val miniId = pane?.id
    // Mini (ui.mini) may come and stand on Resume, or fret over a long conversation (D9: its marks are kept).
    MiniParked(miniId, ready = busy == null, long = m?.long?.isNotEmpty() == true && pane?.paneKind == "ui")
    DsTheme {
        BoxWithConstraints(Modifier.fillMaxSize().miniTarget(miniId, "pk-veil").miniActivity(miniId)) {
            val fold = DsParkedFold.of(maxHeight)
            Column(Modifier.fillMaxSize()) {
                Box(Modifier.weight(1f).fillMaxWidth().clipToBounds()) {
                    Box(Modifier.fillMaxSize().parkedTranscript()) { preview() }
                    // Nothing behind the card takes a touch.
                    Box(Modifier.fillMaxSize().clickable(remember { MutableInteractionSource() }, indication = null, onClick = {}).clearAndSetSemantics { })
                }
                if (m != null) Box(Modifier.fillMaxWidth().padding(DsDimens.S2), contentAlignment = Alignment.BottomCenter) {
                    DsParkedCard(
                        m, onResume, onPeek, Modifier.widthIn(max = DsChatLog.MaxW).fillMaxWidth(),
                        busy = busy, error = error, onDismissError = onDismissError, fold = fold,
                        hook = { k -> Modifier.miniTarget(miniId, k) },
                    )
                }
            }
        }
    }
}

/** Grey lines where text was: what a parked pane shows when there is no copy of it. Still: no shimmer. */
@Composable
fun GhostLines() {
    Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        for (w in listOf(0.9f, 0.7f, 0.85f, 0.5f, 0.95f, 0.6f, 0.8f, 0.4f, 0.75f, 0.9f)) {
            Box(Modifier.fillMaxWidth(w).height(10.dp).clip(RoundedCornerShape(5.dp)).background(DsColors.Bg3))
        }
    }
}
