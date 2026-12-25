package mv.obitech.crundi.ui.ds

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mv.obitech.crundi.ui.theme.DsColors
import mv.obitech.crundi.ui.theme.DsDimens
import mv.obitech.crundi.ui.theme.DsType

/**
 * The workbench Factory panel's sizes (spec 7a 3.6 and 3.7, the web's factory.css fac-bench, fac-waitline,
 * fac-over, fac-dock and the header's fac-ph folds).
 */
object DsBenchDimens {
    /** The foot, the wait line over the canvas and the bar over a transcript: 40 high. */
    val BarH = 40.dp
    /** The phone's dock to the Director's chat: 52 high. */
    val DockH = 52.dp
    /** Under this panel width, Open in Factories, Pin and Full screen go into "…" (the web's 564). */
    val FoldOpen = 564.dp
    /** Under this, the header's timer goes; the dot stays (the web's 504). */
    val FoldTimer = 504.dp
    /** Under this, Tree | Canvas keeps its two icons alone (the web's 447). */
    val FoldSegWords = 447.dp
    /** Under this the word "Factory" goes before the run's name is cut (the web's 458, WS-8). */
    val FoldWord = 458.dp
    /** The lede of the panel with nothing running: 46 characters of 12.5 at most. */
    val LedeMaxW = 320.dp
}

/**
 * A panel header's run, after its title (the Factory panel's "Crundi redesign, r7 ● 1:52:10", the web's
 * fac-ph-run; [id] the run's short id, in mono): the name in the kind's style truncates first, so the header's [title] keeps its width; then the
 * state's dot and, when [timer], its work timer. Goes in DsPanelHeader's badge, in place of its kind and state.
 */
@Composable
fun DsPanelRun(name: String, state: DsPanelState?, timer: Boolean, title: String, phone: Boolean = false, modifier: Modifier = Modifier, id: String = "") {
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val titleW = remember(title, phone, density) { with(density) { measurer.measure(title, if (phone) DsType.PhTitlePhone else DsType.Label, maxLines = 1).size.width.toDp() } }
    BoxWithConstraints(modifier.testTag("ds-panel-run")) {
        Row(
            Modifier.widthIn(max = (maxWidth - titleW - DsDimens.PhGap).coerceAtLeast(0.dp)),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(DsDimens.PhGap),
        ) {
            // "Crundi redesign, r7": the run's short id in mono, as the web's fac-ph-run.
            val words = if (id.isEmpty()) AnnotatedString(name) else buildAnnotatedString {
                append("$name, ")
                withStyle(SpanStyle(fontFamily = DsType.Mono, fontFeatureSettings = DsType.Tabular)) { append(id) }
            }
            Text(words, Modifier.weight(1f, fill = false), style = DsType.Meta, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
            if (state != null) Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(DsDimens.ConnGap)) {
                DsStatusDot(state.dot, live = state.live, label = if (state.word == null) state.say else null)
                if (state.word != null) Text(state.word, style = DsType.Meta.copy(color = DsColors.T2), maxLines = 1, softWrap = false)
                if (timer && state.since > 0) DsWorkTimer(state.since)
            }
        }
    }
}
